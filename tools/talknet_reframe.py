"""Local audiovisual reframing with TalkNet-ASD and OpenCV YuNet.

TalkNet-ASD by Tao et al., https://github.com/TaoRuijie/TalkNet-ASD.
The model code is fetched from the pinned Python 3.12 fork at setup.
"""
import argparse
from dataclasses import dataclass, field
import hashlib
import json
import math
from pathlib import Path
import shutil
import subprocess
import sys
from urllib.request import urlopen

import cv2
import numpy as np
from python_speech_features import mfcc
import torch

FPS = 25
SAMPLE_RATE = 16000
DETECT_EVERY = 4
MAX_FACE_TRACKS = 6
ROOT = Path(sys.prefix) / "talknet-assets"
SOURCE = ("https://raw.githubusercontent.com/nawta/TalkNet-ASD-py312/"
          "ac6bbdf175d57500e9f9c3fb1bb12779242d2b95/")
WEIGHTS_URL = ("https://huggingface.co/AlekseyKorshuk/talknet-asd/resolve/"
               "main/pretrain_TalkSet.model")
WEIGHTS_HASH = "d985ddd07dca08864a28337726f5b7d91b6426bebc7327f0e9b21cf9ff1cc937"
YUNET_URL = ("https://media.githubusercontent.com/media/opencv/opencv_zoo/"
             "main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx")
YUNET_HASH = "8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4"


def download(url, destination, sha256=None):
    destination.parent.mkdir(parents=True, exist_ok=True)
    if destination.is_file() and sha256:
        with destination.open("rb") as cached:
            if hashlib.file_digest(cached, "sha256").hexdigest() == sha256:
                return
    partial = destination.with_suffix(destination.suffix + ".partial")
    try:
        with urlopen(url, timeout=60) as response, partial.open("wb") as output:
            shutil.copyfileobj(response, output)
        if sha256:
            with partial.open("rb") as fetched:
                if hashlib.file_digest(fetched, "sha256").hexdigest() != sha256:
                    raise ValueError(f"Arquivo de modelo inválido: {destination.name}")
        partial.replace(destination)
    finally:
        partial.unlink(missing_ok=True)


class TalkNet(torch.nn.Module):
    def __init__(self):
        super().__init__()
        sys.path.insert(0, str(ROOT))
        from model.talkNetModel import talkNetModel

        self.model = talkNetModel()
        self.classifier = torch.nn.Linear(256, 2)
        state = torch.load(ROOT / "talknet.model", map_location="cpu", weights_only=True)
        state = {name.removeprefix("module."): tensor for name, tensor in state.items()}
        prefix = "model."
        self.model.load_state_dict({
            name.removeprefix(prefix): tensor for name, tensor in state.items()
            if name.startswith(prefix)
        })
        self.classifier.load_state_dict({
            "weight": state["lossAV.FC.weight"],
            "bias": state["lossAV.FC.bias"],
        })
        self.eval()

    @torch.inference_mode()
    def score(self, audio, video):
        net = self.model
        audio_features = net.forward_audio_frontend(torch.from_numpy(audio)[None])
        visual_features = net.forward_visual_frontend(torch.from_numpy(video)[None])
        joined = net.forward_cross_attention(audio_features, visual_features)
        return self.classifier(net.forward_audio_visual_backend(*joined)).softmax(-1)[:, 1].numpy()


def face_detector():
    return cv2.FaceDetectorYN.create(str(ROOT / "yunet.onnx"), "", (320, 320), 0.65, 0.3)


def setup_assets():
    for filename in ("talkNetModel.py", "audioEncoder.py", "visualEncoder.py", "attentionLayer.py"):
        download(SOURCE + "model/" + filename, ROOT / "model" / filename)
    download(WEIGHTS_URL, ROOT / "talknet.model", WEIGHTS_HASH)
    download(YUNET_URL, ROOT / "yunet.onnx", YUNET_HASH)
    face_detector().detect(np.zeros((320, 320, 3), dtype=np.uint8))
    scores = TalkNet().score(np.zeros((48, 13), np.float32), np.zeros((12, 112, 112), np.float32))
    if len(scores) != 12 or not np.isfinite(scores).all():
        raise ValueError("O teste de inferência do TalkNet não produziu resultados válidos.")


@dataclass
class Track:
    detections: list = field(default_factory=list)
    start: int = 0
    boxes: np.ndarray | None = None
    scores: np.ndarray | None = None

    @property
    def end(self):
        return self.start + len(self.boxes)


def iou(a, b):
    upper = np.maximum(a[:2], b[:2])
    lower = np.minimum(a[:2] + a[2:], b[:2] + b[2:])
    intersection = np.prod(np.maximum(0, lower - upper))
    return intersection / (np.prod(a[2:]) + np.prod(b[2:]) - intersection)


def detect_tracks(video):
    detector = face_detector()
    capture = cv2.VideoCapture(str(video))
    if not capture.isOpened():
        raise RuntimeError("Não consegui abrir o vídeo para reenquadrar.")
    if abs(capture.get(cv2.CAP_PROP_FPS) - FPS) > 0.05:
        capture.release()
        raise ValueError("O vídeo intermediário do TalkNet precisa estar a 25 quadros por segundo.")
    width = int(capture.get(cv2.CAP_PROP_FRAME_WIDTH))
    height = int(capture.get(cv2.CAP_PROP_FRAME_HEIGHT))
    scale = min(1, 640 / max(width, height))
    size = (max(1, round(width * scale)), max(1, round(height * scale)))
    detector.setInputSize(size)
    tracks = []
    active = []
    frame_index = 0
    try:
        while True:
            present, frame = capture.read()
            if not present:
                break
            if frame_index % DETECT_EVERY == 0:
                _, faces = detector.detect(cv2.resize(frame, size))
                boxes = [] if faces is None else [
                    face[:4] / scale for face in sorted(faces, key=lambda face: -face[-1])[:MAX_FACE_TRACKS]
                    if min(face[2:4]) >= 12
                ]
                active = [track for track in active if frame_index - track.detections[-1][0] <= 2 * DETECT_EVERY]
                pairs = sorted(
                    ((iou(track.detections[-1][1], box), i, j)
                     for i, track in enumerate(active) for j, box in enumerate(boxes)),
                    reverse=True,
                )
                used_tracks, used_boxes = set(), set()
                for overlap, i, j in pairs:
                    if overlap < 0.22 or i in used_tracks or j in used_boxes:
                        continue
                    active[i].detections.append((frame_index, boxes[j]))
                    used_tracks.add(i)
                    used_boxes.add(j)
                for j, box in enumerate(boxes):
                    if j not in used_boxes:
                        track = Track([(frame_index, box)])
                        tracks.append(track)
                        active.append(track)
            frame_index += 1
    finally:
        capture.release()
    if frame_index == 0:
        raise ValueError("O vídeo intermediário não contém quadros.")
    usable = []
    for track in tracks:
        frames, boxes = zip(*track.detections)
        if len(frames) < 2:
            continue
        track.start = frames[0]
        end = min(frame_index, frames[-1] + DETECT_EVERY)
        times = np.arange(track.start, end)
        track.boxes = np.column_stack([np.interp(times, frames, values) for values in np.array(boxes).T])
        usable.append(track)
    return usable, frame_index, width, height


def face_image(frame, box):
    x, y, w, h = box
    side = max(2, round(max(w, h) * 1.35))
    left = round(x + w / 2 - side / 2)
    top = round(y + h / 2 - side / 2 + h * 0.10)
    matrix = np.array([[112 / side, 0, -left * 112 / side], [0, 112 / side, -top * 112 / side]])
    return cv2.warpAffine(frame, matrix, (112, 112), borderMode=cv2.BORDER_REPLICATE)


def extract_audio(ffmpeg, video, frame_count):
    data = subprocess.run(
        [ffmpeg, "-v", "error", "-i", str(video), "-vn", "-ac", "1", "-ar", str(SAMPLE_RATE),
         "-f", "s16le", "pipe:1"],
        check=True, stdout=subprocess.PIPE,
    ).stdout
    samples = np.frombuffer(data, dtype="<i2")
    target = frame_count * (SAMPLE_RATE // FPS) + 400
    samples = np.pad(samples[:target], (0, max(0, target - len(samples))))
    return mfcc(samples, SAMPLE_RATE, numcep=13, winlen=0.025, winstep=0.01).astype(np.float32)


def score_tracks(ffmpeg, video, tracks, frame_count):
    if not tracks:
        return
    audio = extract_audio(ffmpeg, video, frame_count)
    model = TalkNet()
    capture = cv2.VideoCapture(str(video))
    try:
        for track in tracks:
            # Use bounded windows with context on both sides of each output block.
            block_size, context = 50, 12
            track.scores = np.zeros(len(track.boxes), np.float32)
            for start in range(0, len(track.boxes), block_size):
                end = min(start + block_size, len(track.boxes))
                left, right = max(0, start - context), min(len(track.boxes), end + context)
                capture.set(cv2.CAP_PROP_POS_FRAMES, track.start + left)
                faces = []
                for box in track.boxes[left:right]:
                    present, frame = capture.read()
                    if not present:
                        raise RuntimeError("Não consegui ler o quadro de um rosto.")
                    faces.append(face_image(cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY), box))
                features = audio[(track.start + left) * 4:(track.start + right) * 4]
                scores = model.score(features, np.asarray(faces, dtype=np.float32))
                track.scores[start:end] = scores[start - left:end - left]
    finally:
        capture.release()


def camera_positions(tracks, frame_count, fallback):
    begins, ends = {}, {}
    for index, track in enumerate(tracks):
        begins.setdefault(track.start, []).append(index)
        ends.setdefault(track.end, []).append(index)
    active = set()
    current = None
    contender = None
    stable = 0
    filtered = None
    for frame in range(frame_count):
        active.difference_update(ends.get(frame, ()))
        active.update(begins.get(frame, ()))
        scores = {i: tracks[i].scores[frame - tracks[i].start] for i in active}
        best = max(sorted(scores), key=lambda i: (scores[i], -i), default=None)
        if current not in active:
            current = None
        if best is not None and scores[best] >= 0.55:
            if current is None:
                current = best
            elif best != current and scores[best] > scores[current] + 0.12:
                stable = stable + 1 if best == contender else 1
                contender = best
                if stable >= 7:
                    current, contender, stable = best, None, 0
            else:
                contender, stable = None, 0
        else:
            contender, stable = None, 0
        if current is not None:
            x, y, w, h = tracks[current].boxes[frame - tracks[current].start]
            target = (x + w / 2, y + h / 2)
        else:
            target = filtered if filtered is not None and active else fallback
        filtered = target if filtered is None else tuple(a + (b - a) * 0.22 for a, b in zip(filtered, target))
        yield filtered


def tracking_points(tracks, count, width, height, anchor):
    if not tracks:
        raise ValueError("Nenhum rosto estável foi detectado neste trecho.")
    if anchor is None:
        if not any(np.any(track.scores >= 0.55) for track in tracks):
            raise ValueError("Não consegui identificar quem fala. Experimente marcar um rosto.")
        positions = camera_positions(tracks, count, (width / 2, height / 2))
    else:
        frame = min(count - 1, round(anchor["time"] * FPS))
        x, y = anchor["x"] * width, anchor["y"] * height
        candidates = []
        for track in tracks:
            if not track.start <= frame < track.end:
                continue
            left, top, w, h = track.boxes[frame - track.start]
            dx = (x - left) / w - 0.5
            dy = (y - top) / h - 0.5
            if abs(dx) <= .72 and abs(dy) <= .72:
                candidates.append((dx * dx + dy * dy, track))
        if not candidates:
            raise ValueError("Clique sobre o rosto em um quadro em que ele esteja visível.")
        selected = min(candidates, key=lambda candidate: candidate[0])[1]
        positions = locked_positions(selected, count)
    step = max(5, math.ceil(count / 1998))
    return [[round(frame / FPS, 3), round(float(x) / width, 5), round(float(y) / height, 5)]
            for frame, (x, y) in enumerate(positions) if frame % step == 0 or frame == count - 1]


def locked_positions(track, count):
    center = None
    for frame in range(count):
        x, y, w, h = track.boxes[min(len(track.boxes) - 1, max(0, frame - track.start))]
        target = (x + w / 2, y + h / 2)
        center = target if center is None else tuple(a + (b - a) * .22 for a, b in zip(center, target))
        yield center


def render(ffmpeg, video, output, tracks, frame_count, width, height, framing, video_args, subtitle_filter=None):
    # Use an exact integer 9:16 crop, even-sized for yuv420p.
    units = min(width // 18, height // 32)
    if units == 0:
        raise ValueError("O vídeo é pequeno demais para um corte vertical.")
    crop_width, crop_height = units * 18, units * 32
    default_x = {"left": crop_width / 2, "right": width - crop_width / 2}.get(framing, width / 2)
    positions = camera_positions(tracks, frame_count, (default_x, height / 2))
    capture = cv2.VideoCapture(str(video))
    pixel_format = [] if '-pix_fmt' in video_args else ['-pix_fmt', 'yuv420p']
    filters = 'scale=1080:1920:flags=bicubic'
    if subtitle_filter:
        filters += ',' + subtitle_filter
    try:
        with subprocess.Popen([
            ffmpeg, "-hide_banner", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24",
            "-s", f"{crop_width}x{crop_height}", "-r", str(FPS), "-i", "pipe:0", "-i", str(video),
            "-map", "0:v", "-map", "1:a", "-vf", filters, *video_args, *pixel_format, "-c:a", "copy",
            "-movflags", "+faststart", str(output),
        ], stdin=subprocess.PIPE) as encoder:
            try:
                for x, y in positions:
                    present, frame = capture.read()
                    if not present:
                        raise RuntimeError("O vídeo terminou antes da exportação do TalkNet.")
                    left = min(max(round(x - crop_width / 2), 0), width - crop_width)
                    top = min(max(round(y - crop_height / 2), 0), height - crop_height)
                    encoder.stdin.write(frame[top:top + crop_height, left:left + crop_width].tobytes())
            except Exception:
                encoder.kill()
                raise
            finally:
                encoder.stdin.close()
            if encoder.wait() != 0:
                raise RuntimeError("O FFmpeg não conseguiu exportar o reenquadramento TalkNet.")
    finally:
        capture.release()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--setup", action="store_true")
    parser.add_argument("--input", type=Path)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--ffmpeg")
    parser.add_argument("--framing", choices=("center", "left", "right"), default="center")
    parser.add_argument("--threads", type=int, default=4)
    parser.add_argument("--subtitle-filter")
    parser.add_argument("--tracking-json", type=Path)
    parser.add_argument("--anchor", type=json.loads)
    parser.add_argument('--video-args', nargs=argparse.REMAINDER, default=['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22'])
    args = parser.parse_args()
    torch.set_num_threads(max(1, args.threads))
    cv2.setNumThreads(min(max(1, args.threads), 4))
    if args.setup:
        setup_assets()
        return
    if not args.input or not (args.output or args.tracking_json) or not args.ffmpeg:
        parser.error("--input, --output e --ffmpeg são obrigatórios para reenquadrar.")
    print("TalkNet: detectando rostos…", flush=True)
    tracks, count, width, height = detect_tracks(args.input)
    if args.anchor is None:
        print("TalkNet: analisando quem está falando…", flush=True)
        score_tracks(args.ffmpeg, args.input, tracks, count)
    if args.tracking_json:
        points = tracking_points(tracks, count, width, height, args.anchor)
        args.tracking_json.write_text(json.dumps(points), encoding="utf-8")
        return
    print("TalkNet: exportando vídeo vertical…", flush=True)
    render(args.ffmpeg, args.input, args.output, tracks, count, width, height, args.framing, args.video_args, args.subtitle_filter)


if __name__ == "__main__":
    main()


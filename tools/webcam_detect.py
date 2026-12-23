"""Suggest a corner webcam crop from a few frames, using the existing OpenCV install."""
import argparse
import json
import math
import sys


def detect(video, start, end):
    try:
        import cv2
    except ImportError:
        sys.exit("O OpenCV está indisponível. Instale o TalkNet ou marque a área manualmente.")

    cv2.setNumThreads(1)
    detector = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml")
    capture = cv2.VideoCapture(video)
    candidates = []
    try:
        for index, ratio in enumerate((.12, .32, .56, .76, .9)):
            capture.set(cv2.CAP_PROP_POS_MSEC, (start + (end - start) * ratio) * 1000)
            ok, frame = capture.read()
            if not ok:
                continue
            height, width = frame.shape[:2]
            scale = min(1, 640 / width)
            gray = cv2.cvtColor(cv2.resize(frame, None, fx=scale, fy=scale), cv2.COLOR_BGR2GRAY)
            frame_height, frame_width = gray.shape
            faces = detector.detectMultiScale(gray, scaleFactor=1.13, minNeighbors=6, minSize=(20, 20))
            for x, y, w, h in faces:
                center_x, center_y = (x + w / 2) / frame_width, (y + h / 2) / frame_height
                if (center_x < .28 or center_x > .72) and (center_y < .32 or center_y > .68):
                    candidates.append((index, center_x, center_y, w / frame_width, h / frame_height))
    finally:
        capture.release()

    winner = []
    for _, x, y, w, h in candidates:
        nearby = {}
        for index, px, py, pw, ph in candidates:
            if math.hypot(px - x, py - y) < .08 and .5 < pw / w < 2 and .5 < ph / h < 2:
                nearby.setdefault(index, (px, py, pw, ph))
        if len(nearby) > len(winner):
            winner = list(nearby.values())

    if len(winner) < 3:
        return None
    x = sum(face[0] for face in winner) / len(winner)
    y = sum(face[1] for face in winner) / len(winner)
    width = min(.5, max(.14, max(face[2] for face in winner) * 2.5))
    height = min(.5, max(.16, max(face[3] for face in winner) * 2.7))
    return {"x": max(0, min(1-width, x-width/2)), "y": max(0, min(1-height, y-height/2)),
            "w": width, "h": height}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("video")
    parser.add_argument("start", type=float)
    parser.add_argument("end", type=float)
    args = parser.parse_args()
    print(json.dumps(detect(args.video, args.start, args.end)))

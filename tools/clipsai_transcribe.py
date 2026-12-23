import argparse
import json
import math
import sys
import wave

import numpy
import torch
from whisperx.alignment import align, load_align_model


def read_audio(file):
    with wave.open(file, 'rb') as audio:
        if (audio.getnchannels(), audio.getsampwidth(), audio.getframerate()) != (1, 2, 16000):
            raise ValueError('Esperado áudio WAV mono PCM de 16 bits a 16 kHz.')
        return numpy.frombuffer(audio.readframes(audio.getnframes()), dtype='<i2').astype(numpy.float32) / 32768


class Aligner:
    def __init__(self, prefer_gpu):
        self.models = {}
        self.devices = [('cpu', 'CPU')]
        if prefer_gpu:
            options = [('cuda', 'ROCm' if torch.version.hip else 'CUDA'), ('xpu', 'Intel XPU')]
            self.devices[:0] = [(key, label) for key, label in options
                                if (engine := getattr(torch, key, None)) is not None and engine.is_available()]

    def align_audio(self, segments, audio):
        with torch.inference_mode():
            for device, label in self.devices.copy():
                try:
                    if device not in self.models:
                        self.models[device] = load_align_model('pt', device)
                    model, metadata = self.models[device]
                    return align(segments, model, metadata, audio, device), label
                except (RuntimeError, NotImplementedError) as error:
                    if device == 'cpu':
                        raise
                    print(f'WhisperX: {label} indisponível. {error}', file=sys.stderr)
                    self.devices.remove((device, label))
                    self.models.pop(device, None)

    def align_file(self, job):
        with open(job['segments'], encoding='utf-8') as source:
            segments = json.load(source)
        result, device = self.align_audio(segments, read_audio(job['input']))
        words = []
        for word in result['word_segments']:
            start, end = word.get('start'), word.get('end')
            text = word['word'].strip()
            if text and start is not None and end is not None and math.isfinite(start) and math.isfinite(end) and end > start:
                words.append({'start': start, 'end': end, 'text': text})
        with open(job['output'], 'w', encoding='utf-8') as output:
            json.dump({'words': words, 'device': device}, output, ensure_ascii=False)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--input')
    parser.add_argument('--segments')
    parser.add_argument('--output')
    parser.add_argument('--jobs')
    parser.add_argument('--threads', default=4, type=int)
    parser.add_argument('--device', choices=('auto', 'cpu'), default='cpu')
    args = parser.parse_args()
    if args.jobs:
        with open(args.jobs, encoding='utf-8') as source:
            jobs = json.load(source)
    elif args.input and args.segments and args.output:
        jobs = [{'input': args.input, 'segments': args.segments, 'output': args.output}]
    else:
        parser.error('Informe os arquivos do alinhamento ou um lote.')

    torch.set_num_threads(max(1, args.threads))
    engine = Aligner(args.device == 'auto')
    for job in jobs:
        engine.align_file(job)


if __name__ == '__main__':
    main()

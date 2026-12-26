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
    def __init__(self, prefer_gpu, threads):
        self.models = {}
        self.recognizers = {}
        self.threads = threads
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

    def recognize(self, audio):
        from whisperx import load_model

        # CTranslate2 uses CUDA or CPU. The separate aligner can also use other PyTorch devices.
        choices = [device for device, _ in self.devices if device in ('cpu', 'cuda')]
        for device in choices:
            try:
                if device not in self.recognizers:
                    self.recognizers[device] = load_model(
                        'small', device, compute_type='float16' if device == 'cuda' else 'int8',
                        language='pt', vad_method='silero', threads=self.threads)
                return self.recognizers[device].transcribe(audio, batch_size=4, language='pt')['segments']
            except (RuntimeError, NotImplementedError, ValueError) as error:
                if device == 'cpu':
                    raise
                print(f'WhisperX: reconhecimento na GPU indisponível. {error}', file=sys.stderr)
                self.recognizers.pop(device, None)
                self.devices = [(key, label) for key, label in self.devices if key != device]
                torch.cuda.empty_cache()

    def align_file(self, job):
        audio = read_audio(job['input'])
        if job.get('recognize'):
            segments = self.recognize(audio) if audio.size and numpy.max(numpy.abs(audio)) >= 0.0005 else []
        else:
            with open(job['segments'], encoding='utf-8') as source:
                segments = json.load(source)
        if segments:
            result, device = self.align_audio(segments, audio)
        else:
            result, device = {'word_segments': []}, 'CPU'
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
    engine = Aligner(args.device == 'auto', max(1, args.threads))
    for job in jobs:
        try:
            engine.align_file(job)
        except Exception as error:
            if not args.jobs:
                raise
            print(f'WhisperX: falha neste corte. {error}', file=sys.stderr)


if __name__ == '__main__':
    main()

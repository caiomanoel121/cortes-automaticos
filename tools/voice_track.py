"""Extract the vocal stem for transcription only, preserving sample positions."""
import sys
import torch
import torchaudio
import soundfile as sf

torch.set_num_threads(6)
device = 'cuda' if torch.cuda.is_available() else 'cpu'
bundle = torchaudio.pipelines.HDEMUCS_HIGH_MUSDB_PLUS
model = bundle.get_model().eval().to(device)
rate = bundle.sample_rate

@torch.inference_mode()
def separate(source, target):
    data, original = sf.read(source, dtype='float32', always_2d=True)
    audio = torch.from_numpy(data.T.copy())
    length = audio.shape[-1]
    if audio.shape[0] == 1:
        audio = audio.expand(2, -1)
    audio = torchaudio.functional.resample(audio, original, rate)
    step = 6 * rate
    padding = rate
    result = []
    for pos in range(0, audio.shape[-1], step):
        left = max(0, pos - padding)
        chunk = audio[:, left:pos+step+padding].to(device)
        scale = chunk.std().clamp_min(1e-6)
        mean = chunk.mean()
        stems = model(((chunk-mean)/scale).unsqueeze(0))
        voice = stems[0, model.sources.index('vocals')].mean(0) * scale
        result.append(voice[pos-left:pos-left+step].cpu())
    voice = torchaudio.functional.resample(torch.cat(result), rate, 16000)
    samples = round(length * 16000 / original)
    voice = torch.nn.functional.pad(voice, (0, max(0, samples-voice.numel())))[:samples]
    sf.write(target, voice.numpy(), 16000, subtype='PCM_16')
    print(target, flush=True)

for source, target in zip(sys.argv[1::2], sys.argv[2::2]):
    separate(source, target)

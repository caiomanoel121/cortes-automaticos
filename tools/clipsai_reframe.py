import argparse
import os
import torch
from clipsai import AudioVideoFile, MediaEditor, resize

parser = argparse.ArgumentParser()
parser.add_argument('--input', required=True)
parser.add_argument('--output', required=True)
args = parser.parse_args()
token = os.environ.get('CORTES_CLIPSAI_TOKEN', '')
if not token:
    raise SystemExit('Configure o token Hugging Face no app antes de reenquadrar.')

crops = resize(
    video_file_path=os.path.abspath(args.input),
    pyannote_auth_token=token,
    aspect_ratio=(9, 16),
    samples_per_segment=7,
    face_detect_width=640,
    device='cuda' if torch.cuda.is_available() else 'cpu',
)
editor = MediaEditor()
editor.resize_video(
    original_video_file=AudioVideoFile(os.path.abspath(args.input)),
    resized_video_file_path=os.path.abspath(args.output),
    width=crops.crop_width,
    height=crops.crop_height,
    segments=crops.to_dict()['segments'],
)

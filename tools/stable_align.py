"""Align the original Large-v3 transcript. No second decoding or rewriting."""
import json,sys,wave,os
import numpy as np
import stable_whisper
import torch

def align(model,job):
    with wave.open(job['audio'],'rb') as f:
        assert (f.getnchannels(),f.getsampwidth(),f.getframerate())==(1,2,16000)
        samples=np.frombuffer(f.readframes(f.getnframes()),dtype='<i2').astype('float32')/32768
    text=' '.join(w['text'] for w in job['words'])
    result=model.align(samples,text,language='pt',verbose=None,regroup=False,fast_mode=True)
    if not result: raise ValueError('Sem alinhamento')
    out=[dict(start=w.start,end=w.end,text=w.word.strip()) for w in result.all_words()]
    if ''.join(w['text'] for w in out).replace(' ','')!=text.replace(' ',''):
        raise ValueError('Texto divergente')
    return out

if __name__=='__main__':
    torch.set_num_threads(3)
    model=stable_whisper.load_faster_whisper(os.environ.get('CORTES_STABLE_MODEL','large-v3'),device='cpu',compute_type='int8',cpu_threads=6)
    for job in json.load(open(sys.argv[1],encoding='utf-8')):
        try:
            words=align(model,job)
            with open(job['output'],'w',encoding='utf-8') as out:json.dump(words,out)
            print(job['output'],len(words),flush=True)
        except Exception as err:
            print(type(err).__name__,str(err),file=sys.stderr,flush=True)

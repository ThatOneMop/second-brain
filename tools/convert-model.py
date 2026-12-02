# Convert minishlab/potion-base-8M (model2vec, MIT) to the app's int8 format.
# usage: python3 tools/convert-model.py <downloaded-model-dir> web-app/models/potion-base-8M
import json, struct, sys, os, numpy as np
src, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
raw = open(os.path.join(src, 'model.safetensors'), 'rb').read()
n = struct.unpack('<Q', raw[:8])[0]; head = json.loads(raw[8:8 + n])
e = head['embeddings']; a, b = e['data_offsets']
emb = np.frombuffer(raw[8 + n + a: 8 + n + b], dtype=np.float32).reshape(e['shape'])
scale = np.abs(emb).max(axis=1); scale[scale == 0] = 1
q = np.clip(np.round(emb / scale[:, None] * 127), -127, 127).astype(np.int8)
q.tofile(os.path.join(out, 'emb.i8')); (scale / 127).astype(np.float32).tofile(os.path.join(out, 'scales.f32'))
tok = json.load(open(os.path.join(src, 'tokenizer.json')))
vocab = sorted(tok['model']['vocab'].items(), key=lambda kv: kv[1])
assert [i for _, i in vocab] == list(range(len(vocab))) and len(vocab) == emb.shape[0]
open(os.path.join(out, 'vocab.txt'), 'w').write('\n'.join(w for w, _ in vocab) + '\n')
cfg = json.load(open(os.path.join(src, 'config.json')))
json.dump({'name': 'potion-base-8M', 'source': 'https://huggingface.co/minishlab/potion-base-8M', 'license': 'MIT',
           'dim': int(emb.shape[1]), 'vocab': len(vocab), 'normalize': bool(cfg.get('normalize', True)), 'unk': tok['model']['unk_token'],
           'lowercase': True, 'stripAccents': True, 'maxCharsPerWord': tok['model']['max_input_chars_per_word'], 'format': 'int8-rowscale-v1'},
          open(os.path.join(out, 'meta.json'), 'w'), indent=1)
err = np.abs(q.astype(np.float32) * (scale / 127)[:, None] - emb).max()
print('rows', emb.shape, 'max abs quant error', float(err))

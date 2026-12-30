// Limpa a voz com o DeepFilterNet, só no processador. Quem chama volta ao filtro do FFmpeg se algo falhar.
const fs = require('node:fs'), path = require('node:path');

const wanted = fx => Boolean(!fx.mute && (fx.denoise || fx.enhanceAudio));
// "Melhorar áudio" só atenua: jogo e música de fundo continuam no vídeo. "Reduzir ruído" limpa tudo que não é voz.
const limit = fx => fx.denoise ? 100 : 12;
const files = (folder,base) => ({raw:path.join(folder,base+'_voz.wav'),out:path.join(folder,base+'_voz')});

async function clean({program,ffmpeg,video,folder,base,limit:db = 100,runVideo,signal}) {
  const {raw,out} = files(folder,base);
  // O programa corta 30 ms do fim; a sobra de silêncio é removida depois por quem junta o som.
  await runVideo(ffmpeg,['-v','error','-y','-i',video,'-vn','-af','aresample=48000,apad=pad_dur=0.1','-c:a','pcm_s16le',raw]);
  signal?.throwIfAborted();
  await runVideo(program,['-D','-a',String(db),'-o',out,raw]);
  signal?.throwIfAborted();
  return path.join(out,path.basename(raw));
}

function discard(folder,base) {
  const {raw,out} = files(folder,base);
  for (const file of [raw,out]) try { fs.rmSync(file,{recursive:true,force:true}); } catch {}
}

module.exports = {wanted,limit,clean,discard};

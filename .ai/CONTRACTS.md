# Contratos
O servidor mantém o projeto e cancela o filho com AbortSignal. O motor recebe um caminho WAV local como argumento separado, lê PCM mono 16 kHz i16. Saída por segundo em JSON com second, rms, peak e burst. Falha de formato ou processo permite retorno ao leitor JS. Cancelar encerra o trabalho.
Preservar segments e captionSegments no tempo da fonte. Picos orientam ranking. Normal e Máxima não devem descartar falas com base no volume. Recursos e qualidade são independentes.

Transcrição em blocos (laboratório): speech.exe --transcribe recebe um pedido em JSON e emite uma linha JSON por evento: progress, backend, gpu-failed, failed ou done. O resultado vai para o arquivo indicado. O ponto de retomada usa o formato de resumeChunks. Saída com erro, sem failed, permite voltar ao JavaScript.

Alinhamento das legendas (laboratório): speech.exe --align usa os mesmos eventos. Recebe até quatro cortes com input, output, from e to, e grava clips na mesma ordem, com text, start e end no tempo da fonte.

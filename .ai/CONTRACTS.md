# Contratos
O servidor mantém o projeto e cancela o filho com AbortSignal. O motor recebe um caminho WAV local como argumento separado, lê PCM mono 16 kHz i16. Saída por segundo em JSON com second, rms, peak e burst. Falha de formato ou processo permite retorno ao leitor JS. Cancelar encerra o trabalho.
Preservar segments e captionSegments no tempo da fonte. Picos orientam ranking. Normal e Máxima não devem descartar falas com base no volume. Recursos e qualidade são independentes.

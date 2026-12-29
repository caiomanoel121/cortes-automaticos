# Comparação
Execute node scripts/bench-energy.cjs após o build Rust. Veja .ai/BENCHMARKS.json para valores brutos de quatro rodadas de ordem alternada, incluindo inicialização do filho e JSON. PCM sintético repetido com fração final de 0,28125 s, recém-gravado, cache de disco sem controle. Medianas JS e Rust em ms.

|Minutos|JS|Rust|
|---|---|---|
|10|160|28,5|
|30|594|50,5|
|60|1197,5|85|
|120|2197,5|157,5|

Erro máximo observado zero. Não mede transcrição nem ganho total. Transcrever todas as falas pode elevar o tempo. Próxima meta é comparar tempo até o primeiro corte e tempo total contra a base em hardware idêntico com cache frio e quente.

# Cortes Laboratório 0.6.0-alpha.3

## Teste local
O instalador é para Windows x64 com WebView2. A Alpha 3 possui pasta e atalho próprios e compartilha o perfil br.cortesautomaticos.lab2 com a Alpha 2 para reutilizar os pesos de 9B e projetos. Feche a Alpha 2 antes de abrir a 3. Não publicar. Compilação GNU com aviso de manifestos duplicados ainda exige homologação em outro Windows.

1. Abra Diagnóstico, confirme CPU, RAM, placa, driver e resultados. A primeira execução compara codificação H.264, decodificação D3D11VA, áudio, Whisper e modelos locais instalados. Pode ser interrompida por uma tarefa e retomada quando ociosa. O botão Refazer testes repete as medições.
2. Em IA e desempenho, verifique a opção automática e os detalhes de quantização, contexto e memória. O modelo de referência é Qwen 3.5 9B Q4_K_M. O 4B é exclusivo da escolha manual. Uma máquina nova precisa preparar os pesos. O instalador não contém o Qwen nem o Whisper.
3. Teste um projeto local com um corte e Qualidade Normal. No editor vertical, escolha o rosto ou use o seguimento automático. O modelo YuNet é copiado do aplicativo para o perfil na primeira sugestão ou abertura de revisão, com validação SHA-256. Ele detecta rostos, sem inferir quem está falando.
4. Refaça em Máxima e confira se o início e o desfecho se sustentam. Registre o diagnóstico e envie os logs se falhar.

## Medições
- Vídeo local de 36,76 s. Whisper Large-v3 isolado, seis threads e idioma pt. Vulkan 17,32 s, CPU 44,84 s. Em outro ensaio com voz sintética curta o tempo de carregamento deixou a GPU mais lenta. Não extrapolar para outros computadores.
- Teste scripts/real-lab.cjs, mesmo vídeo em projeto temporário separado. Servidor empacotado, sem simulação de Whisper ou Ollama. A versão anterior levou 40,84 s até revisão. A versão com conversão de IDs em Rust levou 42,17 s, gerou uma proposta, confirmou GPU Vulkan, Qwen 3.5 9B e instalação de YuNet. O teste não aprova o mérito editorial do corte.
- Qwen 3.5 9B Q4_K_M em RX 5700 XT. O ensaio isolado registrou 33/33 camadas na GPU. Uma execução do painel mediu 5,40 GiB de VRAM, 237,8 tokens/s de entrada, 30,1 de geração e 4/6 limites exatos. São roteiros curtos com respostas de referência, sem certificação profissional. O limiar de 83% é experimental.
- O detector offline retornou três posições em cinco segundos de um vídeo real. Não foi medida precisão de rastreamento. Testes cobrem modelo corrompido, cancelamento e ausência de rosto.
- 151 testes Node passaram com FACE_TEST_FFMPEG definido. Dois testes Rust do seletor passaram. O teste scripts/test-first-run.cjs validou duas inicializações em perfil limpo sem modelos e a reutilização dos resultados.

## Limites e continuidade
O seletor classifica alternativas instaladas com resultados locais. Normal prefere o menor tempo estimado acima do limiar. Máxima compara a pontuação antes da velocidade. Sem evidência suficiente mostra a referência 9B e o alerta. Contexto e memória são estimativas. Ollama faz a distribuição efetiva de camadas. A taxa de cópia é da RAM, não da VRAM. A estimativa temporal se restringe à seleção. A disponibilidade de VRAM é amostrada. Não há garantia de que o SO não pagine.
O catálogo oficial em qwen-catalog.json tem sete entradas GGUF (Q4_K_M e Q8_0). Não foram publicados nomes hipotéticos de Q5_K_M, Q6_K ou FP16. O motor aceita esses tipos em registros futuros validados. Pesos e execução local confirmados para o 9B Q4_K_M. As demais variantes foram verificadas por metadados e licença, sem ensaio neste equipamento.
Ainda faltam a migração integral do pipeline Node, paridade de recursos do Electron, validação do falante ativo, telemetria avançada de GPU e testes independentes em NVIDIA, Intel e Windows 10. Os IDs de fala são usados na classificação local de cortes de duração fixa. Os demais caminhos conservam a estratégia anterior.

## Verificação de instalação
O instalador de 203875660 bytes retornou código zero. Os 236 arquivos conferem por SHA-256 com o pacote de distribuição. A abertura do binário apontado pelo atalho confirmou editor, seletor de qualidade, formulário e painel de diagnóstico. O aplicativo de teste fechou corretamente.
SHA-256 do instalador D449B728DA64DE17AA07A248514F778312DA4669437BACABA0F4F02C94966A6F.

Qualidade Máxima também testada no mesmo vídeo de 36,76 s. A revisão contextual ampliada do Qwen 3.5 9B foi confirmada. Uma proposta em 67,27 s com Whisper Large-v3 Vulkan e detector instalado. Medições individuais sem controle de temperatura ou cache.

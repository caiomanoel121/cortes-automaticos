# Laboratório 0.6.0-alpha.1

## Distribuição
Instalador Windows x64 de 176525251 bytes sem assinatura. SHA256 3AF65134B6FE756AB73CAB1836B558B7C289F979D28D3E08A52CF429EDBEE68A.
NSIS retornou zero. Atalho do laboratório resolveu para o binário instalado, idêntico ao compilado. WebView2 carregou formulário, seletor, editor e pilotUI. Nenhum processo Node do laboratório ficou ativo após o teste. Não há validação em uma segunda máquina. O linker GNU avisou sobre manifestos Windows duplicados. Revalidar DPI, permissões e WebView2 no Windows 10 e 11.

## Escopo
145 testes Node passaram. Cobertura inclui exportação individual e em lote, editor, retomada, falha do provedor, validação de configuração, cache, rejeição de POST sem token ou de outra origem e encerramento do servidor. Integrações de IA simuladas nesses testes não demonstram qualidade editorial.
O servidor de compatibilidade Node ainda executa o pipeline e serve o editor HTML. Rust controla o processo e a janela Tauri e lê PCM. SQLite armazena até 16 transcrições locais de até 8 MiB cada. Expiração de sete dias aplicada ao acessar o cache. Identidade inclui SHA256 do áudio e metadados do modelo, executável e opções. Os textos ficam no perfil local e persistem após desinstalação. Modelos Whisper do perfil estável são verificados em leitura.
A ponte ainda não implementa chaves de API, sessão de navegador, manutenção Electron, atualização, Lixeira, configuração de Python, upload externo ou instalação de rastreadores. O laboratório depende de IA local configurada. Não substituir o canal estável.

## Ensaios locais de mídia
Medianas de cinco execuções da leitura PCM. Tempos em ms. Cada exportação de teste usou FFmpeg H.264/AAC e FFprobe confirmou 10 s em cada faixa.

|Fonte|Duração em s|Extração|Rust|JS|Exportação|
|---|---:|---:|---:|---:|---:|
|CORREÇÃO|36,76|97|19|12|815|
|Grafeno|6425,03|11232|135|2035|1083|
|Jogadores|773,93|1704|35|251|884|
|Quanto custa|984,47|1852|40|320|866|

Diferença máxima zero em 8222 intervalos. Whisper small-q5_1 PT processou a primeira fonte em 16,676 s. O teste curto mostra custo de inicialização do filho. Os ensaios foram por componente. Não medem tempo total nem seleção final do Qwen.

## Pendências para produção
Migrar execução, persistência e agendamento para Rust. Validar sobrecarga, recuperação, memória GPU, ajuste por backend e cache por etapa. Completar ASR com VAD e revisão, inferência nativa e avaliação por IDs. Integrar falante ativo, visão, alinhamento e revisão por modo. Validar APIs, acessibilidade, diálogos, segurança e paridade com 0.5.0. Medir WER, CER, seleção, diversidade e sincronização com material anotado. Testar hardware AMD, NVIDIA e Intel. Não há aprovação para publicar.

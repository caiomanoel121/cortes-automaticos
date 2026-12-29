'use strict';
// Independent answer key, never sent to the model. No personal content.
const cases=[
 ['Relato de defeito',['Beleza, voltou?','Escolhi instalar no HD para manter o SSD livre.','O programa confirmou a pasta, mas os modelos foram parar no SSD.','Mostrei o caminho no explorador e repeti a instalação. O erro aconteceu de novo.','Agora outra coisa, o áudio...'],[1,3]],
 ['Virada em partida',['Acabou a partida anterior.','O chat pediu para eu mudar a cor.','Só restava um jogador contra três.','Ele fingiu fugir e voltou pela ponte.','Os três caíram na armadilha e ele venceu a rodada.'],[2,4]],
 ['Resposta completa',['Por que você desistiu da prova?','Eu não desisti. A organização suspendeu a prova por causa da chuva.','Quando liberaram a pista eu voltei e terminei em quinto.','E no ano seguinte, como...','Deixa eu abrir o gráfico.'],[0,2]],
 ['Tutorial sem cortar a conclusão',['Pera, tá gravando?','Como recuperar uma legenda fora de sincronia?','Meça o atraso da primeira palavra e mova a faixa pelo mesmo intervalo.','Confira o final também. Se o atraso crescer, corrija a taxa de quadros.','Sobre a thumbnail amanhã eu mostro.'],[1,3]],
 ['Correção de notícia',['A transmissão está no ar.','Fulano disse que fecharam a estrada.','A informação foi corrigida pela prefeitura.','A estrada está aberta, apenas uma faixa ficou bloqueada até o meio-dia.','Qual é a previsão do tempo?'],[1,3]],
 ['História com desfecho',['Eu quase perdi a entrevista mais importante do ano.','O gravador ficou sem bateria no começo da conversa.','Por sorte o microfone da câmera tinha gravado tudo.','Já que estamos aqui, deixe o like.','Tem mais uma pergunta...'],[0,2]]
];
async function benchmark(url,model,context,signal){
 const prompt='Você é editor profissional. Para cada vídeo identifique separadamente qual fala inicia o assunto principal e qual é a última fala que o conclui. Escolha um único intervalo contínuo por vídeo. Não inclua saudações, pedidos de like, perguntas incompletas ou comentários sem relação com o tema. Retenha pergunta, contexto, correção e desfecho completos. Exclua distrações. Use IDs inclusivos de 0 a 4. Devolva apenas JSON {"cortes":[[inicio,fim],...]} na ordem dos vídeos. '+JSON.stringify(cases.map(([topic,lines])=>[topic,lines.map((line,i)=>String(i)+' - '+line)]));
 const r=await fetch(url+'/api/generate',{method:'POST',redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(150000)]),headers:{'Content-Type':'application/json'},body:JSON.stringify({model,prompt,stream:false,think:false,format:{type:'object',properties:{cortes:{type:'array',minItems:6,maxItems:6,items:{type:'array',minItems:2,maxItems:2,items:{type:'integer',minimum:0,maximum:4}}}},required:['cortes'],additionalProperties:false},keep_alive:'30s',options:{temperature:0,seed:7,num_ctx:context,num_predict:384}})});
 if(!r.ok)throw Error('Ollama HTTP '+r.status);
 const data=await r.json();
 const ranges=JSON.parse(data.response).cortes;
 if(!Array.isArray(ranges)||ranges.length!==cases.length)throw Error('Quantidade de cortes inválida');
 if(require.main===module)console.log(ranges);
 const correct=cases.filter(([, ,expected],i)=>JSON.stringify(expected)===JSON.stringify(ranges[i])).length;
 const speed=(n,t)=>n>0&&t>0?Math.round(n*1e10/t)/10:0;
 const perf={model,context,score:Math.round(100*correct/cases.length),cases:cases.length,correct,promptRate:speed(data.prompt_eval_count,data.prompt_eval_duration),rate:speed(data.eval_count,data.eval_duration),loadMs:Math.round(data.load_duration/1e6),totalMs:Math.round(data.total_duration/1e6)};
 return perf;
}
module.exports={benchmark};
if(require.main===module)benchmark('http://127.0.0.1:39196','qwen3.5:9b',8192,new AbortController().signal).then(console.log).catch(e=>{console.error(e);process.exitCode=1});

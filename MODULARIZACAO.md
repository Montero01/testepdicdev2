# Revisão das etapas 4 a 7
O index agora referencia sete scripts iniciais (199.346 bytes antes da compressão). A versão publicada auditada referenciava 26 (1.543.659 bytes). O laboratório empacota os módulos no próprio HTML para funcionar sem rede e não serve como medição do tráfego da aplicação.

As rotas e dependências são geridas em assets/modulos.js. A abertura respeita a autorização e o último destino escolhido. As folhas de estilo setoriais são ativadas por rota e voltam a ficar inativas ao sair. Componentes de painel compartilhados estão em painel-setorial.css. A paleta e os botões globais continuam compartilhados.

A leitura das listas básicas na entrada permanece paginada. Após salvar uma foto não há nova busca geral. Alterações em certificados atualizam a lista de certificados. Edição e criação de meta atualizam metas, enquanto exclusão e Indicadores atualizam ambas as listas. Os índices em memória são reconstruídos após leituras. A consulta dos cartões usa até três tarefas paralelas. Não houve alteração SQL, medição em produção ou mudança de política de acesso.

O comando npm test executa a suíte local com dados simulados, incluindo testes de navegação concorrente, nova tentativa, isolamento e escopo das leituras. O pacote de código continua configurado para o Supabase real. A demonstração independente usa outro adaptador e não exige conta. Não publicar antes de revisar em homologação.


## Histórico da primeira etapa
# PDI CDE • Modularização 1 a 3
Base verificada em 23/12/2026 no Netlify. Site pdicde, deploy 6b1a92f4210be6bebbdc02ef, origem Montero01/testepdicdev2, branch main, commit 353b8b810464ce771f73a472b6f84c8053188427. Os 38 arquivos coletados coincidiram byte a byte com essa revisão. O backup é do código, não inclui o banco nem os arquivos de usuários.

## Comportamento
Identidade, perfil, listas básicas e autorização central continuam obrigatórios. Comercial, Erika Glass e Gerência consultam permissões em paralelo e só aparecem com resposta positiva. Após oito segundos ou erro, a barra lateral permite reconsultar os acessos. Se Gerência responder depois da entrada, o menu é atualizado sem deslocar o usuário de sua tela. A reconsulta ainda executa reload completo.

PCP e Caixa possuem controladores independentes, criados ao abrir a rota e descartados na saída. Componentes comuns ficam em assets/performance-ui.js. Use assets/numeros.js para quantidades e centavos em Estoque, Logística e orçamento. Os scripts continuam referenciados no HTML. Carregamento sob demanda, otimização das consultas e isolamento de CSS ficam para etapas posteriores.

## Validação
Com Node 26 e npm, executar npm ci --ignore-scripts e npm test na raiz. Ambiente de testes simulado. Os testes anteriores passaram a usar linkedom local e caminhos portáveis. A expectativa da Logística foi atualizada de oito para nove indicadores conforme a versão já publicada. Há nove testes novos em testes/modularidade.cjs.

## Homologação e retorno
Não publique o pacote de fontes como site de testes. Use somente os arquivos da aplicação, com um Supabase de homologação e as políticas equivalentes. A configuração em dados-reais.js ainda aponta ao Supabase real. Não execute SQL para esta mudança. Validar em navegador com colaborador, gerência e supervisão. Conferir permissões e navegação, inclusive com falha simulada em cada contexto opcional, e lançamentos fictícios de PCP, Caixa e Estoque. Testar duas trocas de usuário. Se houver divergência, restaurar o deploy identificado acima. Nenhum deploy foi alterado nesta entrega.

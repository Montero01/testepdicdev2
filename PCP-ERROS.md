# PCP: análises, erros e indicadores dos vendedores

Cada atendimento mantém pedido, vendedor, PCP, data, m² analisados e m² salvos. Foram acrescentados `error_type` e `error_description` na mesma tabela `pdi_pcp_daily`.

## Registro e classificação

- O formulário permite **Não atribuído**, mantém **Sem erro identificado** e oferece as nove categorias detalhadas abaixo.
- A descrição é opcional, até 1.000 caracteres. Ela documenta o que havia e o que foi corrigido.
- Cada atendimento com uma das nove categorias conta como **um erro**. A classificação não presume vários erros no mesmo atendimento.
- **Erros em m² = soma dos m² salvos nos atendimentos com erro selecionado**, conforme definição do Gabriel. Não representa uma nova medição da área defeituosa.
- Registros anteriores continuam sem classificação (`NULL`); não são convertidos automaticamente em erro nem em “Sem erro”. Aplicações antigas também podem transmitir `NULL` durante a transição.
- Os registros diários históricos agrupados, sem vendedor individual, permanecem nos indicadores originais do PCP e fora dos rankings de vendedores.

## Categorias detalhadas — 09/12/2026

1. Anexo Faltando Informações
2. Anexo Ilegível
3. Cor Errada
4. Espessura Errada
5. Faltando Anexo
6. Faltando Beneficiamento
7. Medidas Incorretas
8. Projeto Errado (Digitação Comercial)
9. Projeto Existente no Sistema e Não Atribuído

A pedido do Gabriel, os registros existentes foram deixados como **Não atribuído** (`error_type = NULL`). A migração `sql/pcp_categorias_detalhadas.sql` redefiniu 21 classificações preenchidas e registrou o valor anterior no log com a justificativa da solicitação. Os 206 registros existentes mantiveram seus dados operacionais, descrições e estado de exclusão. A migração confere isso antes de concluir; não deve ser reaplicada para evitar desfazer classificações futuras.

Os rankings de atendimentos e áreas continuam disponíveis. Os rankings de erros passam a considerar apenas os atendimentos reclassificados em uma das nove categorias. Não atribuído e Sem erro identificado não contam como erro. O master autorizado tem **Ajustes da classificação** em cada atendimento: pode revisar categoria e descrição com justificativa, revisão concorrente e auditoria, sem receber permissão para editar áreas, pedido ou vendedor. A função pública `pdi_pcp_error_classify` aceita somente esses campos; a migração está em `sql/pcp_classificacao_master.sql`.

A categoria “Projeto Existente no Sistema e Não Atribuído” é um erro específico de projeto; difere do estado “Não atribuído” da classificação.

## Duplicidade e mérito

A chave considera **mesmo dia + mesmo pedido + mesmo vendedor + mesmos m² analisados + mesmos m² salvos**, entre todos os PCPs. PCP, descrição e tipo de erro não mudam essa chave. Zeros à esquerda são mantidos na exibição; por exemplo, `00123` e `123` representam o mesmo pedido para a proteção de duplicidade.

Um índice único parcial recusa um segundo registro ativo, inclusive em inserções concorrentes e correções que colidam com outro atendimento. O primeiro registro gravado mantém o mérito. M² diferentes, vendedor diferente, pedido diferente ou outro dia permitem outro atendimento. Não há substituição silenciosa do primeiro lançamento. A proteção por ID contra reenvio após perda de resposta continua funcionando e compara também os novos campos.

Na verificação de implantação não havia grupos de duplicatas ativas pela chave definida, portanto nenhum lançamento real foi excluído. O índice cobre atendimentos individuais, sem reinterpretar agregados históricos. Exclusões gerenciais existentes continuam preservando o histórico e retirando o lançamento dos indicadores.

## Visão geral

O desempenho dos PCPs aparece primeiro. Logo abaixo, um bloco **Desempenho comercial de vendas · análises e erros**, recolhido por padrão, reúne o relatório dos vendedores. O mesmo recorte de datas e PCP dos indicadores originais alimenta:

- Vendedores mais repetidos por quantidade de atendimentos; quantidade de pedidos distintos também é informada.
- Rankings de erros por quantidade e por m² salvos, de m² analisados e de m² salvos.
- Principal erro de cada vendedor, definido pela maior frequência. Empates mostram todas as categorias líderes.
- Ranking dos tipos de erro por quantidade e área salva.
- Relação diária por vendedor e médias por vendedor: total ÷ dias distintos com atendimento do vendedor no recorte. Dias sem análise não entram no divisor.
- Quatro gráficos expansíveis usando o motor e os temas existentes: barras, pizza por tipo de erro, evolução com tendência e dispersão.

Áreas são somadas por atendimento. Quando um pedido tiver análises distintas legítimas, elas participam separadamente; o número de pedidos distintos não é a quantidade de atendimentos. Atendimentos sem classificação são apresentados como Não atribuído e não entram na contagem de erros.

## Acesso e auditoria

Mantidos os acessos anteriores: PCP registra seus próprios atendimentos de hoje; Rodrigo F. L. Campos e gestão autorizada corrigem com justificativa. A descrição pode ser complementada sem alterar as áreas, com a mesma revisão e auditoria de qualquer correção. Rankings consolidados seguem restritos à gestão autorizada de Produção. O desperdício independente por PCP e data permanece inalterado.

Tipo e descrição entram automaticamente no antes/depois do log e foram adicionados ao CSV de desempenho. Nenhum privilégio geral sobre `profiles` ou sobre as tabelas de PCP foi ampliado; a consulta de indicadores usa somente as colunas já autorizadas e respeita RLS.

## Validação

- `testes/pcp-erros-vendedores.sql`: fixtures e eventos em transação com `ROLLBACK`; testa duplicidade entre PCPs, outro dia, m² diferentes, zeros à esquerda, validação, cálculos, médias, filtros, categorias empatadas, acesso, correção, log, CSV e exclusão.
- `testes/pcp-atendimentos.sql`: regressão real de RLS, atendimentos múltiplos e desperdício independente.
- `node testes/pcp-erros-vendedores.mjs`: DOM com API simulada, formulários, reenvio, campos opcionais, correção de descrição, CSV, rankings e motor real dos quatro gráficos.
- `node testes/pcp-desperdicio-independente.mjs`: regressão do desperdício e 171 verificações de interface/adaptador.
- `python testes/visual-estilos.py`: 3.256 verificações estáticas de CSS em 60 cenários. Não substitui renderização em navegador nem login real de cada usuário.

A função de indicadores foi validada sob `authenticated`, com privilégios por coluna. A migração consolidada em `sql/pcp_erros_vendedores.sql` contém essa versão final.

# Importação de vendas: prévia desatualizada sem repetição

## Problema e correção

As funções de negócio usavam `RAISE ... ERRCODE='40001'` para indicar revisões desatualizadas. Esse código identifica falhas reais de serialização do PostgreSQL. O executor de transações utilizado pelo PostgREST pode repetir automaticamente essas transações, mesmo que a versão enviada nunca venha a se tornar válida.

Os conflitos explícitos de revisão passaram a usar **`PT409`**, que o PostgREST devolve como **HTTP 409**. A operação é interrompida e a mensagem chega ao usuário. A repetição automática de falhas reais de serialização do banco continua sob controle do PostgreSQL/PostgREST; nenhuma configuração de logs ou de isolamento foi alterada.

Na importação, tanto a campanha desatualizada quanto os lançamentos modificados depois da prévia retornam **Prévia desatualizada. Leia a planilha novamente e gere uma nova prévia**.

## Comportamento da tela

- Cada leitura de arquivo consulta novamente o acesso, os participantes, a data e a revisão atual da campanha, respeitando as permissões existentes.
- A revisão recebida fica vinculada à prévia usada na confirmação.
- Ao receber um conflito, a tela remove a prévia e os vínculos anteriores, libera o campo de arquivo e exige nova leitura. Limpar o campo permite selecionar novamente o mesmo XLS.
- Eventos duplicados durante uma requisição não geram outra confirmação.
- Falhas de rede não provocam reenvio automático. O usuário recebe a mensagem.
- A confirmação concluída não pode reutilizar o botão anterior. Respostas recebidas depois de sair da aba são descartadas.
- As cinco métricas importadas, a preservação dos campos manuais, a substituição sem soma, os acessos e a auditoria permanecem com as mesmas regras.

## Escopo no banco

A migração `sql/pdi_conflitos_sem_repeticao.sql` muda apenas os códigos explícitos de conflito e as mensagens de prévia das funções existentes:

- `sales_import`, `sales_save`, `sales_rules`, `sales_delete`;
- `sales_targets_save`, `sales_evaluation_settings`;
- `pdi_logistics_save`, `save_pcp_waste`, `classify_pcp_error`.

As assinaturas, os privilégios, as verificações e a lógica de gravação foram preservados. Os editores de Comercial e Logística reconhecem o novo código. Outras famílias de funções não fazem parte desta migração.

A sessão que estava repetindo a importação foi identificada pelo processo, início da sessão, aplicação e assinatura da consulta antes de ser encerrada. A conferência posterior confirmou sua ausência e a interrupção das repetições na janela observada. Os registros e totais de vendas existentes permaneceram iguais.

## Validação

- `node testes/comercial-importacao-conflitos.mjs`: nova revisão, conflito, nova leitura obrigatória, mesmo arquivo, clique duplo, falha de rede, acesso revogado e resposta tardia.
- `node testes/comercial-importacao-ui.mjs`: leitura, prévia, confirmação explícita, revisão e cinco métricas.
- `testes/comercial-importacao-conflitos.sql`: testes sob RLS com `ROLLBACK`, campanha/lançamento desatualizados, importação válida, reenvio, nova leitura sem soma, atomicidade do lote e acesso negado.
- Regressões do Comercial, metas, PCP e múltiplos pedidos da Logística. Os testes de revisão passaram a esperar `PT409` nas funções alteradas.

Os testes de tela usam DOM e API simulada. Os testes SQL executam as funções reais sob `authenticated`, revertendo integralmente os dados e logs de teste.

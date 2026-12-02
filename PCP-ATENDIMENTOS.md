# PCP · atendimentos por pedido

O PCP registra cada atendimento no dia em que ele acontece. O formulário solicita um número de pedido, o vendedor responsável, os m² analisados e os m² salvos naquele atendimento. É possível registrar vários atendimentos no mesmo dia; o resumo diário soma os valores sem substituir os registros anteriores.

O seletor consulta os nomes e identificadores dos perfis com cargo de Consultor(a) de Vendas em `profiles.position`. Não depende de participantes de campanhas comerciais. Número de pedido é texto numérico para preservar zeros à esquerda. Cada atendimento exige um pedido e um vendedor; os m² salvos podem ser zero e não podem superar os analisados.

Os lançamentos anteriores permanecem identificados como **Registro diário anterior**, com sua lista original de pedidos. Nenhum vendedor foi atribuído retroativamente. Para o dia que já contiver um total no modelo antigo, novos atendimentos devem conter somente valores ainda não registrados.

## Conferência e permissões

O PCP lança somente os próprios atendimentos de hoje. As autorizações de correção e exclusão continuam sob as regras já existentes, com justificativa e auditoria. O histórico e o CSV incluem o vendedor e o pedido do atendimento; o log registra quem criou ou corrigiu o lançamento.

Desperdício continua sendo uma conferência da supervisão autorizada por PCP/data, inclusive antes de qualquer atendimento. Os gráficos e rankings somam primeiro os atendimentos do PCP no dia e aplicam o desperdício uma única vez. Excluir um atendimento não exclui a conferência diária de desperdício.

Enquanto a análise estiver incompleta ou os totais ainda não comportarem o desperdício, o dia fica pendente para os percentuais e a composição. Isso permite registrar o primeiro atendimento mesmo quando a supervisão já informou o desperdício do dia. Os valores brutos continuam visíveis.

## Estrutura e validação

Os atendimentos usam a mesma tabela `pdi_pcp_daily`. A migração `sql/pcp_atendimentos.sql` adiciona `entry_kind`, `seller_id` e `seller_name_snapshot`, substitui a limitação de um lançamento/dia por índice de consulta e ajusta a agregação diária. Os registros anteriores recebem o tipo `legacy_daily`; novos lançamentos usam `service`. A tabela `pdi_pcp_waste` continua com uma conferência ativa por PCP/dia.

O navegador gera uma identidade por envio, mantém essa identidade nas tentativas após falha de conexão e reconhece uma gravação anterior se a resposta tiver sido perdida. Correções usam a revisão atual para não sobrescrever alterações concorrentes.

Verificação de interface: `node testes/pcp-atendimentos.mjs`, além das regressões `testes/interface.mjs` e `testes/pcp-desperdicio-independente.mjs`. Os testes DOM usam a mesma dependência LinkeDOM já utilizada pela bateria do projeto. `testes/pcp-atendimentos.sql` valida os endpoints e as políticas sob RLS em uma transação com `ROLLBACK`; não deixa lançamentos de teste na base.

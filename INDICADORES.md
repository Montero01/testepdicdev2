# Performance → Indicadores

Aplique a migração `supabase/migrations/20261228090000_indicadores.sql` no banco de destino antes de publicar os arquivos da aplicação. Ela cria o esquema privado cde_kpi, o catálogo inicial de 61 indicadores e a função cde_indicadores. A integração depende de public.profiles e auth.uid() do PDI. Não há metas, resultados ou atribuições de exemplo.

1. Entre com uma conta de gestão e escolha o setor e a competência.
2. Em **Agentes do setor**, selecione uma conta do PDI e seu setor principal. Essa associação é exclusiva dos indicadores. Não muda o cadastro de RH.
3. Em **Vínculos e acessos**, marque responsáveis individuais e autorize lançamentos quando necessário. Para remover totalmente o vínculo individual, desmarque as duas caixas. A troca de setor preserva os vínculos.
4. Defina a frequência, a data de referência, a meta, sentido e unidade. Cada lançamento informa o resultado atualizado do mês. O último valor determina a aderência, limitada a 100%. O histórico conserva autor, data em Manaus e meta da ocasião.
5. Em **Regras dos indicadores**, edite os conceitos compartilhados por todas as competências.

Contas com is_master ou papel master, diretor, diretoria ou gerente administram todos os setores. Os demais usuários recebem somente os indicadores do setor principal e os vinculados individualmente. Uma permissão individual de lançamento não permite editar regras, metas ou acessos. Valide os perfis e vínculos no ambiente de destino antes de liberar o uso.

A consulta de metas da equipe continua disponível para a liderança no painel recolhido abaixo dos indicadores. A antiga visão consolidada de outras áreas saiu desta tela.

Execute npm ci e npm test para verificar a interface e os adaptadores com dados simulados.

## Frequências e comparação

Em instalações existentes, aplique apenas a migração 20261229090000_ciclos_kpi.sql antes da atualização do site. Em instalações novas, aplique as duas migrações em ordem. Os registros anteriores permanecem mensais.

Escolha diária, semanal (segunda a domingo), mensal, trimestral ou semestral. A data identifica o período do calendário. Cada meta vale para um indicador, frequência e período. Não há soma nem replicação automática entre frequências.

Em Comparar indicadores, selecione os indicadores desejados ou todos os setores disponíveis. A gestão pode filtrar por responsável atual. A média considera apenas resultados lançados, com pesos iguais e limite de 100% por indicador. A variação em pontos percentuais exige resultados no período selecionado e no anterior da mesma frequência. Períodos em andamento têm valores parciais. Os vínculos atuais não representam atribuições históricas individuais.

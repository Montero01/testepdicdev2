# Performance → Indicadores

Aplique a migração `supabase/migrations/20261228090000_indicadores.sql` no banco de destino antes de publicar os arquivos da aplicação. Ela cria o esquema privado cde_kpi, o catálogo inicial de 61 indicadores e a função cde_indicadores. A integração depende de public.profiles e auth.uid() do PDI. Não há metas, resultados ou atribuições de exemplo.

1. Entre com uma conta de gestão e escolha o setor e a competência.
2. Em **Agentes do setor**, selecione uma conta do PDI e seu setor principal. Essa associação é exclusiva dos indicadores. Não muda o cadastro de RH.
3. Em **Vínculos e acessos**, marque responsáveis individuais e autorize lançamentos quando necessário. Para remover totalmente o vínculo individual, desmarque as duas caixas. A troca de setor preserva os vínculos.
4. Defina meta mensal, sentido e unidade. Cada lançamento informa o resultado atualizado do mês. O último valor determina a aderência, limitada a 100%. O histórico conserva autor, data em Manaus e meta da ocasião.
5. Em **Regras dos indicadores**, edite os conceitos compartilhados por todas as competências.

Contas com is_master ou papel master, diretor, diretoria ou gerente administram todos os setores. Os demais usuários recebem somente os indicadores do setor principal e os vinculados individualmente. Uma permissão individual de lançamento não permite editar regras, metas ou acessos. Valide os perfis e vínculos no ambiente de destino antes de liberar o uso.

A consulta de metas da equipe continua disponível para a liderança no painel recolhido abaixo dos indicadores. A antiga visão consolidada de outras áreas saiu desta tela.

Execute npm ci e npm test para verificar a interface e os adaptadores com dados simulados.

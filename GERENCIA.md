# Gerência · previsão de recebimentos de cartão

A aba **Gerência** usa a planilha original de parcelas para calcular a previsão no navegador. O Supabase guarda um único arquivo privado compartilhado, substituído no mesmo caminho. Clientes, parcelas e valores interpretados não são importados para tabelas financeiras.

O acesso é restrito às identidades de Gabriel M. Monteiro, Kilze Krauss, Danielle S. Araújo, Rose Sobrinho e à conta `deborafortes@pdicde.com`. Os IDs foram vinculados às contas existentes no servidor. Cargo, nome, e-mail editável do perfil ou acesso master de outra pessoa não concedem a aba nem o arquivo.

## Uso

1. Abra **Gerência** e selecione o arquivo XLS ou XLSX, de até 6 MB.
2. Clique em **Analisar arquivo** para conferir quantidade de parcelas, período e total líquido.
3. Use **Testar nesta sessão** para visualizar o arquivo sem enviá-lo.
4. Use **Substituir planilha** para atualizar a fonte compartilhada das cinco contas. A substituição não acrescenta as parcelas ao arquivo anterior.

Depois de uma falha de conexão durante o envio, use **Atualizar arquivo** para consultar a versão confirmada pelo servidor. A revisão do arquivo e a reserva temporária de envio evitam substituições concorrentes sobre uma versão desatualizada. Tamanho e SHA-256 conferem a integridade na leitura.

## Informações e indicadores

O relatório reconhece Referência, Banco, Cliente, Referente a, Valor Líq., V. Tx. Juros, Data Venc., Data Cad., Parc., Taxa Juros, Valor Total e Descrição Cartão. Datas Excel e valores brasileiros são interpretados sem perder a precisão dos centavos. O total líquido e o bruto são conciliados com o rodapé do relatório antes de permitir a substituição.

O painel tem filtros inclusivos **De/Até**, seletor de mês, cliente, banco/conta, cartão e pesquisa. Exibe líquido previsto, bruto, taxas, quantidade de parcelas e pedidos identificados; quatro gráficos expansíveis, projeção mensal, rankings por valor previsto e relação paginada das parcelas.

Cada linha financeira conta como uma parcela. **Parc.** é o número daquela parcela, não o total de parcelas do pedido. Referências **Obra** contam como pedidos identificados únicos. Acertos, cartões não identificados e linhas sem referência permanecem nos valores, com sua identificação sinalizada separadamente. Células vazias não herdam a referência da linha anterior sem uma mescla verdadeira no Excel.

Sem data efetiva de pagamento, os rankings representam valores previstos a receber. Quando uma planilha também trouxer data efetiva de pagamento/baixa/recebimento, o ranking de pontualidade considera somente as parcelas com vencimento e pagamento informados. Data de cadastro não é pagamento.

## Segurança e validação

O bucket permanece privado e sem histórico de versões. Políticas restritivas protegem o arquivo mesmo diante das políticas permissivas antigas de outros buckets. O banco armazena apenas autorização e metadados de controle/auditoria da substituição: usuário, data, nome/tamanho do arquivo, revisão e hash.

A instalação está registrada em `sql/gerencia_previsao_cartoes_teste.sql`; não é necessário reaplicá-la em uma instalação já configurada. Foram validados interpretação XLS/XLSX, filtros, cálculos, navegação, interface, protocolo de armazenamento e permissões no Supabase. O teste SQL usa rollback e não insere objetos nem conteúdo binário diretamente por SQL. Os testes de Storage também usam o SDK 2.45.4 embarcado e verificam a ordem das partes multipart, metadados anteriores ao arquivo, Unicode, MIME e bytes originais. O upload com sessão real e a renderização em navegador ficam para a conferência operacional; a rede dos testes é simulada.

# Correção do envio da planilha da Gerência

O envio de um `File` pelo SDK Supabase embarcado montava um formulário multipart na ordem `cacheControl → arquivo → metadata`. O Storage precisa receber os metadados antes da parte do arquivo. Com os metadados ausentes, a política privada de upload recusava corretamente a gravação, mesmo para uma das cinco contas autorizadas.

A mensagem de acesso restrito vinha da classificação genérica de qualquer resposta 403 do Storage como falta de acesso à Gerência. A autorização da conta e a autorização daquele upload são verificações distintas.

## Correção

O cliente passa a montar explicitamente o formulário na ordem `cacheControl → metadata → arquivo`, mantendo o conteúdo binário e os cinco metadados de controle. O arquivo recebe o MIME correspondente a XLS ou XLSX. O JSON dos metadados segue como campo multipart UTF-8, preservando nomes de arquivo acentuados.

O SDK não recebe novamente a opção `metadata`, evitando uma segunda parte após o arquivo. Ele acrescenta um segundo `cacheControl` ao final; o Storage usa o primeiro valor, que já foi enviado antes do arquivo.

Nenhuma permissão de bucket ou identidade foi ampliada. O caminho continua único, o bucket privado e o upload exige a reserva do usuário autorizado. Em caso de uma recusa operacional do Storage, o cliente revalida o contexto: uma conta ainda autorizada conserva sua prévia e recebe erro de envio; uma conta realmente sem autorização tem os dados retirados da tela.

## Evidência técnica

A implementação de `fileUploadFromRequest` interrompe a leitura dos campos multipart ao encontrar a parte do arquivo e depois consulta `formData.fields.metadata`. O próprio código documenta que os campos devem preceder o arquivo. O probe de autorização recebe `userMetadata`, portanto a política pode continuar validando os metadados completos.

- [Supabase Storage: código analisado, commit 65aab97ab76da1b62b393766db4293786e3a6958](https://github.com/supabase/storage/blob/65aab97ab76da1b62b393766db4293786e3a6958/src/storage/uploader.ts).
- [Fastify Multipart: ordem dos campos](https://github.com/fastify/fastify-multipart/issues/162).

O teste de regressão deve capturar a requisição do SDK real com fetch simulado e conferir que o JSON de metadados aparece antes da parte do arquivo, incluindo nome com acentos, bytes originais e tipo MIME. Os testes de políticas continuam recusando contas externas à lista e metadados inválidos.

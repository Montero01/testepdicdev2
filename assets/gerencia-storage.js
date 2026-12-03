/* Gerência · somente o arquivo original. Linhas interpretadas ficam na memória da tela. */
(() => {
  'use strict';
  const BUCKET = 'pdi-gerencia-cartoes-teste';
  const PATH = 'previsao/atual.bin';
  const MAX_BYTES = 6 * 1024 * 1024;
  function failure(code, message, cause) {
    const error = new Error(message); error.code = code;
    if (cause) error.cause = cause;
    return error;
  }
  function translate(error) {
    if (['ACCESS_DENIED', 'CONFLICT', 'INVALID_FILE', 'UPLOAD_FAILED'].includes(error?.code)) return error;
    if (error?.code === '42501' || String(error?.statusCode || error?.status) === '403')
      return failure('ACCESS_DENIED', 'Seu acesso não está autorizado para Gerência. Entre novamente se a sessão expirou.', error);
    if (error?.code === '40001' || String(error?.statusCode || error?.status) === '409')
      return failure('CONFLICT', 'A planilha foi atualizada ou outra substituição está em andamento. Atualize os dados antes de tentar novamente.', error);
    return failure('UPLOAD_FAILED', 'Não foi possível concluir a operação com a planilha. Confira sua conexão e tente novamente.', error);
  }
  async function rpc(db, name, args) {
    let result;
    try { result = await db.rpc(name, args); } catch (error) { throw translate(error); }
    if (result.error) throw translate(result.error);
    return result.data;
  }
  async function context(db) {
    const result = await rpc(db, 'pdi_management_context');
    if (result?.allowed !== true) return { allowed: false };
    if (result.bucket !== BUCKET || result.path !== PATH || result.max_bytes !== MAX_BYTES)
      throw failure('UPLOAD_FAILED', 'A configuração da planilha não corresponde ao ambiente de testes.');
    return result;
  }
  function authorize(state) {
    if (!state.allowed) throw failure('ACCESS_DENIED', 'Seu acesso não está autorizado para Gerência.');
  }
  async function sha256(file) {
    if (!globalThis.crypto?.subtle) throw failure('INVALID_FILE', 'Abra a plataforma em uma conexão segura para validar a planilha.');
    const bytes = await file.arrayBuffer();
    return [...new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes))].map(x => x.toString(16).padStart(2, '0')).join('');
  }
  async function read(db) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const before = await context(db); authorize(before);
      if (!before.file) return null;
      let result;
      try { result = await db.storage.from(BUCKET).download(PATH); } catch (error) { throw translate(error); }
      if (result.error) throw translate(result.error);
      const blob = result.data;
      const hash = await sha256(blob);
      const after = await context(db); authorize(after);
      if (after.file?.revision !== before.file.revision || hash !== before.file.sha256 || blob.size !== before.file.size) continue;
      const file = typeof File === 'function' ? new File([blob], before.file.original_name, {
        type: blob.type, lastModified: Date.parse(before.file.updated_at)
      }) : blob;
      return { file, metadata: before.file };
    }
    throw failure('CONFLICT', 'A planilha mudou durante a leitura. Atualize os dados para carregar a versão atual.');
  }
  async function replace(db, file, options = {}) {
    if (options.validated !== true) throw failure('INVALID_FILE', 'Confira e valide a leitura da planilha antes de substituí-la.');
    if (!file || typeof file.arrayBuffer !== 'function' || typeof file.name !== 'string'
      || !/\.(xls|xlsx)$/i.test(file.name) || /[/\\]/.test(file.name) || file.name.length > 200
      || !Number.isInteger(file.size) || file.size <= 0 || file.size > MAX_BYTES)
      throw failure('INVALID_FILE', 'Selecione uma planilha XLS ou XLSX de até 6 MB.');
    if (!Object.prototype.hasOwnProperty.call(options, 'expectedRevision')
      || !(options.expectedRevision === null || typeof options.expectedRevision === 'string'))
      throw failure('CONFLICT', 'Atualize os dados antes de substituir a planilha.');
    const before = await context(db); authorize(before);
    if ((before.file?.revision || null) !== options.expectedRevision)
      throw failure('CONFLICT', 'A planilha foi atualizada por outra pessoa. Atualize os dados antes de substituí-la.');
    let identity;
    try { identity = await db.auth.getUser(); } catch (error) { throw translate(error); }
    if (identity.error || !identity.data?.user?.id)
      throw failure('ACCESS_DENIED', 'Entre novamente para substituir a planilha.', identity.error);
    const hash = await sha256(file);
    const lease = await rpc(db, 'pdi_management_upload_begin', { p_expected_revision: options.expectedRevision });
    if (!lease?.token || lease.bucket !== BUCKET || lease.path !== PATH)
      throw failure('UPLOAD_FAILED', 'Não foi possível reservar o envio da planilha.');
    let uploadError = null;
    try {
      // O Storage lê os campos multipart antes da primeira parte de arquivo.
      // Neste SDK, options.metadata com um Blob é anexado depois do arquivo.
      // Montar o formulário explicitamente também preserva nomes em UTF-8.
      const body = new FormData();
      const mime = /\.xlsx$/i.test(file.name) ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'application/vnd.ms-excel';
      body.append('cacheControl', '0');
      body.append('metadata', JSON.stringify({ original_name: file.name, file_size: file.size, sha256: hash,
        uploaded_by: identity.data.user.id, upload_token: lease.token }));
      body.append('file', new Blob([await file.arrayBuffer()], { type: mime }), file.name);
      const result = await db.storage.from(BUCKET).upload(PATH, body, { upsert: true, cacheControl: '0' });
      if (result.error) uploadError = result.error;
    } catch (error) { uploadError = error; }
    // Não remove o original. Uma resposta de rede perdida pode ter confirmado
    // o envio no Storage; o servidor verifica o token antes de declarar falha.
    const finished = await rpc(db, 'pdi_management_upload_finish', { p_token: lease.token, p_succeeded: !uploadError });
    if (!finished?.saved) {
      // Uma recusa do arquivo não significa revogação do acesso ao painel.
      // Só limpa o painel quando o contexto autenticado confirmar a revogação.
      const current = await context(db); authorize(current);
      throw failure('UPLOAD_FAILED', 'Não foi possível salvar a planilha. Sua prévia continua disponível; atualize os dados e tente novamente.', uploadError);
    }
    if (finished.file?.sha256 !== hash || finished.file?.size !== file.size)
      throw failure('CONFLICT', 'Outra planilha foi atualizada durante o envio. Atualize os dados para consultar o arquivo atual.');
    return finished.file;
  }
  window.CDEManagementFile = Object.freeze({ context, read, replace });
})();

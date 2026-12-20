const STORAGE_KEY = 'simulado_oros_upa_v1';

const ESTADO_PADRAO = {
  versao: 1,
  historico: [],
  cadernoErros: {},
  estatisticasAssunto: {},
  sessaoAtiva: null
};

function clonarEstadoPadrao() {
  return {
    versao: 1,
    historico: [],
    cadernoErros: {},
    estatisticasAssunto: {},
    sessaoAtiva: null
  };
}

function normalizarEstado(bruto) {
  if (!bruto || typeof bruto !== 'object') {
    return clonarEstadoPadrao();
  }
  return {
    versao: 1,
    historico: Array.isArray(bruto.historico) ? bruto.historico : [],
    cadernoErros: bruto.cadernoErros && typeof bruto.cadernoErros === 'object' ? bruto.cadernoErros : {},
    estatisticasAssunto: bruto.estatisticasAssunto && typeof bruto.estatisticasAssunto === 'object' ? bruto.estatisticasAssunto : {},
    sessaoAtiva: bruto.sessaoAtiva && typeof bruto.sessaoAtiva === 'object' ? bruto.sessaoAtiva : null
  };
}

export function carregarEstado() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return clonarEstadoPadrao();
    return normalizarEstado(JSON.parse(raw));
  } catch {
    return clonarEstadoPadrao();
  }
}

export function salvarEstado(estado) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(normalizarEstado(estado)));
    return true;
  } catch {
    return false;
  }
}

export function registrarEstatisticaAssunto(disciplina, assunto, acertou) {
  const estado = carregarEstado();
  const chave = `${disciplina}::${assunto}`;
  const atual = estado.estatisticasAssunto[chave] || {
    disciplina,
    assunto,
    total: 0,
    acertos: 0
  };
  atual.total += 1;
  if (acertou) atual.acertos += 1;
  estado.estatisticasAssunto[chave] = atual;
  salvarEstado(estado);
}

export function registrarErro(questaoId, respostaMarcada) {
  const estado = carregarEstado();
  const atual = estado.cadernoErros[questaoId] || {
    erros: 0,
    acertosRevisao: 0,
    ultimaResposta: null,
    data: null
  };
  atual.erros += 1;
  atual.ultimaResposta = respostaMarcada || null;
  atual.data = new Date().toISOString();
  estado.cadernoErros[questaoId] = atual;
  salvarEstado(estado);
}

export function registrarAcertoRevisao(questaoId) {
  const estado = carregarEstado();
  if (!estado.cadernoErros[questaoId]) return false;
  estado.cadernoErros[questaoId].acertosRevisao = (estado.cadernoErros[questaoId].acertosRevisao || 0) + 1;
  delete estado.cadernoErros[questaoId];
  salvarEstado(estado);
  return true;
}

export function removerDoCadernoErros(questaoId) {
  const estado = carregarEstado();
  if (!estado.cadernoErros[questaoId]) return;
  delete estado.cadernoErros[questaoId];
  salvarEstado(estado);
}

export function obterIdsErros() {
  const estado = carregarEstado();
  return Object.keys(estado.cadernoErros);
}

export function salvarHistoricoSimulado(registro) {
  const estado = carregarEstado();
  estado.historico.unshift({
    ...registro,
    id: `SIM-${Date.now()}`,
    data: new Date().toISOString()
  });
  // Mantém os 50 registros mais recentes para não sobrecarregar o localStorage
  if (estado.historico.length > 50) {
    estado.historico = estado.historico.slice(0, 50);
  }
  salvarEstado(estado);
}

export function salvarSessaoAtiva(sessao) {
  const estado = carregarEstado();
  estado.sessaoAtiva = {
    ...sessao,
    atualizadoEm: new Date().toISOString()
  };
  salvarEstado(estado);
}

export function obterSessaoAtiva() {
  return carregarEstado().sessaoAtiva;
}

export function limparSessaoAtiva() {
  const estado = carregarEstado();
  estado.sessaoAtiva = null;
  salvarEstado(estado);
}

export function exportarBackupJSON() {
  const estado = carregarEstado();
  const payload = {
    app: 'simulado-oros-upa',
    exportadoEm: new Date().toISOString(),
    dados: estado
  };
  return JSON.stringify(payload, null, 2);
}

export function importarBackupJSON(textoJson) {
  const parsed = JSON.parse(textoJson);
  const dados = parsed && parsed.dados && typeof parsed.dados === 'object' ? parsed.dados : parsed;
  if (!dados || typeof dados !== 'object') {
    throw new Error('Formato de backup inválido.');
  }
  const normalizado = normalizarEstado(dados);
  if (!salvarEstado(normalizado)) {
    throw new Error('Não foi possível salvar os dados no navegador.');
  }
  return normalizado;
}

export function limparTudo() {
  try {
    localStorage.removeItem(STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}

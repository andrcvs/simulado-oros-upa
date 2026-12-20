import {
  CONFIG_EDITAL,
  carregarBancoDados,
  gerarProvaIco2025,
  gerarProvaRealOros,
  listarAssuntosPorDisciplina,
  filtrarTreino,
  avaliarSimulado,
  formatarNotaBR
} from './engine.js';
import {
  carregarEstado,
  registrarErro,
  registrarAcertoRevisao,
  registrarEstatisticaAssunto,
  obterIdsErros,
  salvarHistoricoSimulado,
  salvarSessaoAtiva,
  obterSessaoAtiva,
  limparSessaoAtiva,
  exportarBackupJSON,
  importarBackupJSON
} from './storage.js';

const ROMANOS = ['I', 'II', 'III', 'IV', 'V', 'VI'];
const REGEX_COMANDO_NEGATIVO = /\b(INCORRETAS|INCORRETOS|INCORRETA|INCORRETO|EXCETO|HOUVE FALHA|FALSAS|FALSOS|FALSA|FALSO|NÃO)\b/gi;

const state = {
  banco: null,
  sessao: null,
  timerHandle: null,
  toastHandle: null,
  textoFontRem: 1.0,
  ultimoResultado: null,
  filtroRevisao: 'todas'
};

const el = (id) => document.getElementById(id);

function escaparHTML(texto) {
  return String(texto ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function destacarNegativosSeguro(texto) {
  const escapado = escaparHTML(texto);
  return escapado.replace(REGEX_COMANDO_NEGATIVO, '<mark class="neg-alert">$1</mark>');
}

function mostrarToast(mensagem) {
  const toast = el('toast');
  toast.textContent = mensagem;
  toast.hidden = false;
  clearTimeout(state.toastHandle);
  state.toastHandle = setTimeout(() => {
    toast.hidden = true;
  }, 2800);
}

function mostrarView(nome) {
  for (const secao of ['loading', 'home', 'config-treino', 'quiz', 'resultado']) {
    el(`view-${secao}`).hidden = secao !== nome;
  }
  const emQuiz = nome === 'quiz';
  el('topbar-quiz-info').hidden = !emQuiz;
  if (!emQuiz) {
    pararTimer();
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function formatarTempo(segundos) {
  const s = Math.max(0, Math.floor(segundos));
  const h = String(Math.floor(s / 3600)).padStart(2, '0');
  const m = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const sec = String(s % 60).padStart(2, '0');
  return `${h}:${m}:${sec}`;
}

function atualizarContagemRegressiva() {
  const agora = new Date();
  const hojeLocal = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate());
  const diaProva = new Date(2026, 11, 27); // 27/12/2026
  const diaCartao = new Date(2026, 11, 23); // 23/12/2026

  const diffDias = Math.round((diaProva - hojeLocal) / 86400000);
  const numEl = el('countdown-days');
  const lblEl = el('countdown-label');
  const subEl = el('cartao-inscricao-note');

  if (diffDias > 1) {
    numEl.textContent = String(diffDias);
    lblEl.textContent = 'dias para a prova (27/12/2026)';
  } else if (diffDias === 1) {
    numEl.textContent = '1';
    lblEl.textContent = 'É amanhã! Prova em 27/12/2026';
  } else if (diffDias === 0) {
    numEl.textContent = 'HOJE';
    lblEl.textContent = 'Dia de Prova — Boa sorte, Ceiça!';
  } else {
    numEl.textContent = '✓';
    lblEl.textContent = 'Prova realizada em 27/12/2026';
  }

  const diffCartao = Math.round((diaCartao - hojeLocal) / 86400000);
  if (diffCartao > 0) {
    subEl.textContent = `Cartão de inscrição: 23/12/2026 (em ${diffCartao} ${diffCartao === 1 ? 'dia' : 'dias'})`;
  } else if (diffCartao === 0) {
    subEl.textContent = 'Cartão de inscrição liberado HOJE (23/12)!';
  } else if (diffDias >= 0) {
    subEl.textContent = 'Cartão de inscrição disponível — confira local/horário!';
  } else {
    subEl.textContent = 'Gabarito preliminar: 28/12 | Recursos: 29/12';
  }
}

function atualizarPainelHome() {
  const estado = carregarEstado();
  const qtdErros = Object.keys(estado.cadernoErros).length;
  el('erros-count-chip').textContent = String(qtdErros);
  el('kpi-erros').textContent = String(qtdErros);
  el('btn-start-erros').disabled = qtdErros === 0;
  el('kpi-simulados').textContent = String(estado.historico.length);

  const provasOficiais = estado.historico.filter((h) => h.modo === 'prova_real');
  if (provasOficiais.length > 0) {
    const melhor = Math.max(...provasOficiais.map((h) => Number(h.nota) || 0));
    el('kpi-melhor-nota').textContent = formatarNotaBR(melhor);
  } else {
    el('kpi-melhor-nota').textContent = '—';
  }

  const histEl = el('recent-history');
  if (estado.historico.length === 0) {
    histEl.innerHTML = '<p class="muted-small">Nenhum simulado finalizado ainda. Que tal começar pela Prova Real de Icó (2025) ou uma Inédita de Orós?</p>';
  } else {
    const itens = estado.historico.slice(0, 5).map((h) => {
      const dataBR = new Date(h.data).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
      const badge = h.modo === 'prova_real'
        ? (h.aprovada ? 'APROVADA' : 'DESCLASSIFICADA')
        : `${h.percentual}%`;
      const cor = h.aprovada ? 'var(--success)' : 'var(--danger)';
      const notaTxt = h.modo === 'prova_real' ? `${formatarNotaBR(h.nota)} pts` : `${h.acertos}/${h.total}`;
      return `
        <div class="history-row">
          <span><strong>${escaparHTML(h.titulo)}</strong> • <span class="muted-small">${dataBR}</span></span>
          <span style="font-weight:800; color:${cor}; white-space:nowrap;">${notaTxt} (${badge})</span>
        </div>
      `;
    }).join('');
    histEl.innerHTML = itens;
  }

  // Banner de retomada
  const ativa = obterSessaoAtiva();
  const banner = el('resume-banner');
  if (ativa && Array.isArray(ativa.questaoIds) && ativa.questaoIds.length > 0) {
    const respondidas = Object.keys(ativa.respostas || {}).length;
    el('resume-title').textContent = `Retomar: ${ativa.titulo}`;
    const tempoTxt = ativa.modo === 'prova_real'
      ? ` • Tempo restante: ${formatarTempo(ativa.tempoRestanteSegundos || 0)}`
      : '';
    el('resume-meta').textContent = `${respondidas} de ${ativa.questaoIds.length} respondidas${tempoTxt}`;
    banner.hidden = false;
  } else {
    banner.hidden = true;
  }

  if (state.banco) {
    const total = state.banco.todasQuestoes.length;
    const pegadinhas = state.banco.todasQuestoes.filter((q) => q.alerta_banca).length;
    el('bank-summary-label').textContent = `Banco completo: ${total} questões (${pegadinhas} marcadas como Pegadinha da Banca) • 4 textos-base`;
  }
}

function pararTimer() {
  if (state.timerHandle) {
    clearInterval(state.timerHandle);
    state.timerHandle = null;
  }
}

function iniciarTimer() {
  pararTimer();
  const timerEl = el('quiz-timer');
  if (!state.sessao || state.sessao.modo !== 'prova_real') {
    timerEl.hidden = true;
    return;
  }

  timerEl.hidden = false;
  const atualizarUI = () => {
    const rest = state.sessao.tempoRestanteSegundos;
    timerEl.textContent = formatarTempo(rest);
    timerEl.classList.toggle('timer-warning', rest <= 1800);
  };

  atualizarUI();
  state.timerHandle = setInterval(() => {
    if (!state.sessao) {
      pararTimer();
      return;
    }
    state.sessao.tempoRestanteSegundos -= 1;
    atualizarUI();

    if (state.sessao.tempoRestanteSegundos === 1800) {
      mostrarToast('Atenção: restam 30 minutos para o término da prova.');
    }
    if (state.sessao.tempoRestanteSegundos % 10 === 0) {
      persistirSessaoAtual();
    }
    if (state.sessao.tempoRestanteSegundos <= 0) {
      pararTimer();
      mostrarToast('Tempo esgotado! Finalizando sua prova...');
      finalizarSessao();
    }
  }, 1000);
}

function persistirSessaoAtual() {
  if (!state.sessao) return;
  salvarSessaoAtiva({
    modo: state.sessao.modo,
    subtipo: state.sessao.subtipo,
    titulo: state.sessao.titulo,
    questaoIds: state.sessao.questoes.map((q) => q.id),
    indiceAtual: state.sessao.indiceAtual,
    respostas: state.sessao.respostas,
    reveladas: state.sessao.reveladas,
    marcadasRevisao: state.sessao.marcadasRevisao,
    tempoRestanteSegundos: state.sessao.tempoRestanteSegundos
  });
}

function iniciarSessao({ modo, subtipo = '', titulo, questoes }) {
  if (!questoes || questoes.length === 0) {
    mostrarToast('Nenhuma questão encontrada para essa seleção.');
    return;
  }
  state.sessao = {
    modo,
    subtipo,
    titulo,
    questoes,
    indiceAtual: 0,
    respostas: {},
    reveladas: {},
    marcadasRevisao: {},
    tempoRestanteSegundos: modo === 'prova_real' ? CONFIG_EDITAL.duracaoSegundos : 0
  };
  persistirSessaoAtual();
  mostrarView('quiz');
  renderizarQuestaoAtual();
  iniciarTimer();
}

function formatarEtiquetaFormato(formato) {
  if (formato === 'quantidade_corretas') return 'Quantidade de corretas (armadilha UPA)';
  if (formato === 'verdadeiro_falso') return 'Julgamento V ou F';
  if (formato === 'proposicoes_romanas') return 'Proposições romanas';
  return '';
}

function limparPrefixoItem(texto, formato) {
  const s = String(texto || '').trim();
  if (formato === 'verdadeiro_falso') {
    return s.replace(/^\(\s*[VFvf]?\s*\)\s*/, '');
  }
  return s.replace(/^(I{1,3}|IV|V|VI)\.\s*/, '');
}

function renderizarQuestaoAtual() {
  const sessao = state.sessao;
  if (!sessao) return;

  const q = sessao.questoes[sessao.indiceAtual];
  const total = sessao.questoes.length;
  const numStr = String(sessao.indiceAtual + 1).padStart(2, '0');
  const totalStr = String(total).padStart(2, '0');

  el('quiz-progress-label').textContent = `Q${numStr} / ${totalStr}`;
  el('q-numero-label').textContent = `Questão ${numStr} de ${totalStr}`;
  el('q-id-label').textContent = q.id;
  el('q-disciplina').textContent = q.disciplina;
  el('q-assunto').textContent = q.assunto_edital;
  el('q-origem').textContent = q.origem;

  // Em Prova Real oculta a etiqueta de "Pegadinha" para não dar dica durante o simulado
  el('q-alerta-banca').hidden = sessao.modo === 'prova_real' || !q.alerta_banca;

  const fmtLabel = formatarEtiquetaFormato(q.formato);
  const fmtEl = el('q-formato-badge');
  fmtEl.hidden = !fmtLabel;
  fmtEl.textContent = fmtLabel;

  el('btn-open-texto').hidden = !q.texto_base_id || !state.banco.textosMap[q.texto_base_id];

  const marcadaRevisao = Boolean(sessao.marcadasRevisao[q.id]);
  el('btn-flag-review').textContent = marcadaRevisao ? '★ Marcada p/ revisar' : '☆ Revisar depois';

  el('q-enunciado').innerHTML = destacarNegativosSeguro(q.enunciado);
  el('q-comando').innerHTML = destacarNegativosSeguro(q.comando_final);

  // Imagem condicional
  const fig = el('q-figure');
  if (q.imagem && q.imagem.src) {
    const img = el('q-img');
    img.src = q.imagem.src;
    img.alt = q.imagem.alt || 'Imagem da questão';
    el('q-img-caption').textContent = q.imagem.legenda || '';
    fig.hidden = false;
  } else {
    fig.hidden = true;
    el('q-img').removeAttribute('src');
  }

  // Itens de julgamento
  const itensEl = el('q-itens');
  if (Array.isArray(q.itens_julgamento) && q.itens_julgamento.length > 0) {
    itensEl.innerHTML = q.itens_julgamento.map((item, idx) => {
      const marker = q.formato === 'verdadeiro_falso' ? '( )' : `${ROMANOS[idx] || idx + 1}.`;
      const textoLimpo = limparPrefixoItem(item, q.formato);
      return `<li><span class="item-marker">${marker}</span><span>${destacarNegativosSeguro(textoLimpo)}</span></li>`;
    }).join('');
    itensEl.hidden = false;
  } else {
    itensEl.innerHTML = '';
    itensEl.hidden = true;
  }

  // Alternativas
  const respostaAtual = sessao.respostas[q.id] || null;
  const revelada = sessao.modo !== 'prova_real' && Boolean(sessao.reveladas[q.id]);
  const altContainer = el('q-alternativas');
  altContainer.innerHTML = '';

  for (const letra of ['a', 'b', 'c', 'd']) {
    const textoAlt = q.alternativas[letra];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'alt-btn';
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', respostaAtual === letra ? 'true' : 'false');

    if (revelada) {
      btn.disabled = true;
      if (letra === q.gabarito) btn.classList.add('correct');
      else if (letra === respostaAtual && respostaAtual !== q.gabarito) btn.classList.add('wrong');
    } else if (respostaAtual === letra) {
      btn.classList.add('selected');
    }

    btn.innerHTML = `<span class="alt-letter">${letra}</span><span>${escaparHTML(textoAlt)}</span>`;
    btn.addEventListener('click', () => selecionarAlternativa(q, letra));
    altContainer.appendChild(btn);
  }

  // Feedback imediato (apenas fora de Prova Real)
  const fb = el('q-feedback');
  if (revelada) {
    const acertou = respostaAtual === q.gabarito;
    fb.className = `feedback-box ${acertou ? 'ok' : 'err'}`;
    el('q-feedback-title').textContent = acertou
      ? `✓ Resposta correta! (Alternativa ${q.gabarito.toUpperCase()})`
      : `✕ Você marcou ${String(respostaAtual).toUpperCase()} — Gabarito correto: ${q.gabarito.toUpperCase()}`;
    el('q-feedback-text').textContent = q.comentario;
    fb.hidden = false;
  } else {
    fb.hidden = true;
  }

  // Botões de navegação
  el('btn-prev-q').disabled = sessao.indiceAtual === 0;
  const ehUltima = sessao.indiceAtual === total - 1;
  el('btn-next-q').hidden = ehUltima;
  el('btn-finish-quiz').hidden = !ehUltima && sessao.modo !== 'prova_real';
  el('btn-finish-quiz').textContent = sessao.modo === 'prova_real' ? 'Finalizar Prova' : 'Ver Resultado';
}

function selecionarAlternativa(questao, letra) {
  const sessao = state.sessao;
  if (!sessao) return;

  if (sessao.modo !== 'prova_real' && sessao.reveladas[questao.id]) {
    return;
  }

  sessao.respostas[questao.id] = letra;

  if (sessao.modo !== 'prova_real') {
    sessao.reveladas[questao.id] = true;
    const acertou = letra === questao.gabarito;
    registrarEstatisticaAssunto(questao.disciplina, questao.assunto_edital, acertou);
    if (acertou) {
      if (sessao.subtipo === 'caderno_erros') {
        const removida = registrarAcertoRevisao(questao.id);
        if (removida) mostrarToast('Excelente! Questão removida do Caderno de Erros.');
      }
    } else {
      registrarErro(questao.id, letra);
    }
  }

  persistirSessaoAtual();
  renderizarQuestaoAtual();
}

function finalizarSessao() {
  const sessao = state.sessao;
  if (!sessao) return;
  pararTimer();

  const avaliacao = avaliarSimulado(sessao.questoes, sessao.respostas);

  // Atualiza Caderno de Erros e estatísticas ao finalizar Prova Real
  if (sessao.modo === 'prova_real') {
    for (const item of avaliacao.itensDetalhados) {
      if (item.marcada !== null) {
        registrarEstatisticaAssunto(item.questao.disciplina, item.questao.assunto_edital, item.correta);
        if (!item.correta) {
          registrarErro(item.questao.id, item.marcada);
        }
      }
    }
  }

  salvarHistoricoSimulado({
    modo: sessao.modo,
    titulo: sessao.titulo,
    total: avaliacao.total,
    acertos: avaliacao.acertos,
    erros: avaliacao.erros,
    emBranco: avaliacao.emBranco,
    nota: avaliacao.nota,
    percentual: avaliacao.percentual,
    aprovada: avaliacao.aprovada
  });

  limparSessaoAtiva();
  state.ultimoResultado = { sessao, avaliacao };
  state.filtroRevisao = 'todas';
  renderizarResultado();
  mostrarView('resultado');
}

function renderizarResultado() {
  const { sessao, avaliacao } = state.ultimoResultado;
  const hero = el('result-hero');
  hero.className = `result-hero ${avaliacao.aprovada ? 'aprovada' : 'desclassificada'}`;

  el('res-status-stamp').textContent = sessao.modo === 'prova_real'
    ? avaliacao.statusTexto
    : (avaliacao.aprovada ? 'BOM DESEMPENHO (≥ 60%)' : 'REFORÇAR ESTUDOS (< 60%)');

  el('res-title').textContent = sessao.titulo;
  el('res-nota').textContent = formatarNotaBR(avaliacao.nota);
  el('res-nota-max').textContent = `/ ${formatarNotaBR(avaliacao.notaMaxima)} pontos`;
  el('res-acertos').textContent = String(avaliacao.acertos);
  el('res-erros').textContent = String(avaliacao.erros);
  el('res-branco').textContent = String(avaliacao.emBranco);
  el('res-percentual').textContent = `${formatarNotaBR(avaliacao.percentual)}%`;

  el('res-corte-note').textContent = sessao.modo === 'prova_real'
    ? 'Regra oficial (Edital nº 001/2026, item 8.1): 3,2 pontos por acerto; mínimo eliminatório de 18 acertos (57,6 pontos = 60%).'
    : 'No modo treino, cada acerto vale 3,2 pontos apenas como referência proporcional.';

  // Ordem oficial dos critérios de desempate: Específicas -> Português -> Gerais
  const discList = [
    avaliacao.porDisciplina.especificas,
    avaliacao.porDisciplina.portugues,
    avaliacao.porDisciplina.gerais
  ].filter((d) => d.total > 0);

  el('res-disciplinas').innerHTML = discList.map((d) => {
    const pct = d.total > 0 ? Math.round((d.acertos / d.total) * 100) : 0;
    const rankTexto = d.prioridadeDesempate <= 2
      ? `${d.prioridadeDesempate}º critério de desempate`
      : 'Bloco de Conhecimentos Gerais';
    return `
      <div class="tiebreak-card ${d.prioridadeDesempate <= 2 ? 'priority' : ''}">
        <span class="tiebreak-rank">${rankTexto}</span>
        <h4>${escaparHTML(d.nome)}</h4>
        <div class="tiebreak-score">${d.acertos}/${d.total} (${pct}%)</div>
        <div class="muted-small">${formatarNotaBR(d.pontos)} pontos</div>
        <div class="progress-bar"><div class="progress-fill" style="width:${pct}%"></div></div>
      </div>
    `;
  }).join('');

  const idsErradas = avaliacao.itensDetalhados.filter((i) => !i.correta).map((i) => i.questao.id);
  const btnRev = el('btn-res-review-erros');
  btnRev.hidden = idsErradas.length === 0;
  btnRev.onclick = () => {
    const qs = idsErradas.map((id) => state.banco.questoesMap[id]).filter(Boolean);
    iniciarSessao({
      modo: 'treino',
      subtipo: 'caderno_erros',
      titulo: 'Revisão de Erros do Simulado',
      questoes: qs
    });
  };

  renderizarListaRevisao();
}

function renderizarListaRevisao() {
  const { avaliacao } = state.ultimoResultado;
  const filtro = state.filtroRevisao;

  const itens = avaliacao.itensDetalhados.filter((item) => {
    if (filtro === 'erradas') return item.marcada !== null && !item.correta;
    if (filtro === 'certas') return item.correta;
    if (filtro === 'pegadinhas') return item.questao.alerta_banca;
    return true;
  });

  const container = el('res-review-list');
  if (itens.length === 0) {
    container.innerHTML = '<p class="muted-small">Nenhuma questão nesse filtro.</p>';
    return;
  }

  container.innerHTML = itens.map((item) => {
    const q = item.questao;
    const cls = item.marcada === null ? 'blank' : (item.correta ? 'ok' : 'err');
    const statusTxt = item.marcada === null
      ? 'Em branco'
      : (item.correta ? '✓ Acerto' : `✕ Erro (marcou ${item.marcada.toUpperCase()})`);
    return `
      <article class="review-item ${cls}">
        <div class="review-item-head">
          <strong>Q${String(item.numero).padStart(2, '0')} • ${escaparHTML(q.disciplina)}</strong>
          <span><strong>${statusTxt}</strong> • Gabarito: <strong>${q.gabarito.toUpperCase()}</strong></span>
        </div>
        <p>${destacarNegativosSeguro(q.enunciado)}</p>
        <p class="muted-small"><strong>Alternativa correta (${q.gabarito.toUpperCase()}):</strong> ${escaparHTML(q.alternativas[q.gabarito])}</p>
        <p><strong>Comentário:</strong> ${escaparHTML(q.comentario)}</p>
      </article>
    `;
  }).join('');
}

function abrirModalTexto() {
  if (!state.sessao) return;
  const q = state.sessao.questoes[state.sessao.indiceAtual];
  const texto = state.banco.textosMap[q.texto_base_id];
  if (!texto) return;

  el('modal-texto-title').textContent = texto.titulo;
  el('modal-texto-fonte').textContent = texto.fonte;
  const body = el('modal-texto-body');
  body.style.fontSize = `${state.textoFontRem}rem`;
  body.innerHTML = texto.paragrafos.map((p) => `<p>${escaparHTML(p)}</p>`).join('');
  el('modal-texto').hidden = false;
}

function abrirModalZoom() {
  if (!state.sessao) return;
  const q = state.sessao.questoes[state.sessao.indiceAtual];
  if (!q.imagem || !q.imagem.src) return;
  el('zoom-img').src = q.imagem.src;
  el('zoom-img').alt = q.imagem.alt || '';
  el('zoom-caption').textContent = q.imagem.legenda || q.imagem.alt || '';
  el('modal-zoom').hidden = false;
}

function abrirGradeQuestoes() {
  if (!state.sessao) return;
  const grid = el('question-map-grid');
  grid.innerHTML = state.sessao.questoes.map((q, idx) => {
    const classes = ['map-cell'];
    if (idx === state.sessao.indiceAtual) classes.push('current');
    else if (state.sessao.marcadasRevisao[q.id]) classes.push('flagged');
    else if (state.sessao.respostas[q.id]) classes.push('answered');
    return `<button type="button" class="${classes.join(' ')}" data-idx="${idx}">${String(idx + 1).padStart(2, '0')}</button>`;
  }).join('');

  grid.querySelectorAll('.map-cell').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.sessao.indiceAtual = Number(btn.dataset.idx);
      el('modal-map').hidden = true;
      persistirSessaoAtual();
      renderizarQuestaoAtual();
    });
  });

  el('modal-map').hidden = false;
}

function atualizarFiltrosTreino() {
  if (!state.banco) return;
  const disc = el('filtro-disciplina').value;
  const assuntoSel = el('filtro-assunto');
  const assuntoAtual = assuntoSel.value;

  const assuntos = listarAssuntosPorDisciplina(state.banco, disc);
  assuntoSel.innerHTML = '<option value="todos">Todos os assuntos</option>' +
    assuntos.map((a) => `<option value="${escaparHTML(a)}">${escaparHTML(a)}</option>`).join('');

  if (assuntos.includes(assuntoAtual)) {
    assuntoSel.value = assuntoAtual;
  }
  atualizarContagemTreino();
}

function atualizarContagemTreino() {
  const qs = filtrarTreino(state.banco, {
    disciplina: el('filtro-disciplina').value,
    assunto: el('filtro-assunto').value,
    formato: el('filtro-formato').value,
    apenasPegadinhas: el('filtro-pegadinhas').checked,
    embaralharResultado: false
  });
  el('treino-matching-count').textContent = `${qs.length} ${qs.length === 1 ? 'questão encontrada' : 'questões encontradas'}`;
  el('btn-confirm-treino').disabled = qs.length === 0;
}

function bindEventos() {
  el('btn-home-brand').addEventListener('click', () => {
    pararTimer();
    atualizarPainelHome();
    mostrarView('home');
  });

  el('btn-start-prova-oros').addEventListener('click', () => {
    const qs = gerarProvaRealOros(state.banco);
    iniciarSessao({
      modo: 'prova_real',
      subtipo: 'oros_inedita',
      titulo: 'Prova Real — Simulado Inédito Orós/UPA',
      questoes: qs
    });
  });

  el('btn-start-prova-ico').addEventListener('click', () => {
    const qs = gerarProvaIco2025(state.banco);
    iniciarSessao({
      modo: 'prova_real',
      subtipo: 'ico_2025',
      titulo: 'Prova Real — Icó/CE (2025)',
      questoes: qs
    });
  });

  el('btn-open-treino').addEventListener('click', () => {
    atualizarFiltrosTreino();
    mostrarView('config-treino');
  });

  el('btn-back-from-config').addEventListener('click', () => {
    atualizarPainelHome();
    mostrarView('home');
  });

  el('filtro-disciplina').addEventListener('change', atualizarFiltrosTreino);
  el('filtro-assunto').addEventListener('change', atualizarContagemTreino);
  el('filtro-formato').addEventListener('change', atualizarContagemTreino);
  el('filtro-pegadinhas').addEventListener('change', atualizarContagemTreino);

  el('form-treino').addEventListener('submit', (e) => {
    e.preventDefault();
    const disc = el('filtro-disciplina').value;
    const qs = filtrarTreino(state.banco, {
      disciplina: disc,
      assunto: el('filtro-assunto').value,
      formato: el('filtro-formato').value,
      apenasPegadinhas: el('filtro-pegadinhas').checked,
      embaralharResultado: true
    });
    iniciarSessao({
      modo: 'treino',
      subtipo: 'treino_guiado',
      titulo: disc === 'todas' ? 'Treino Guiado — Misto' : `Treino — ${disc}`,
      questoes: qs
    });
  });

  el('btn-start-pegadinhas').addEventListener('click', () => {
    const qs = filtrarTreino(state.banco, { apenasPegadinhas: true, embaralharResultado: true });
    iniciarSessao({
      modo: 'treino',
      subtipo: 'pegadinhas',
      titulo: 'Modo Pegadinhas da Patativa',
      questoes: qs
    });
  });

  el('btn-start-erros').addEventListener('click', () => {
    const ids = obterIdsErros();
    const qs = filtrarTreino(state.banco, { idsRestritos: ids, embaralharResultado: true });
    if (qs.length === 0) {
      mostrarToast('Seu Caderno de Erros está vazio!');
      return;
    }
    iniciarSessao({
      modo: 'treino',
      subtipo: 'caderno_erros',
      titulo: 'Caderno de Erros',
      questoes: qs
    });
  });

  el('btn-resume-session').addEventListener('click', () => {
    const ativa = obterSessaoAtiva();
    if (!ativa) return;
    const questoes = ativa.questaoIds.map((id) => state.banco.questoesMap[id]).filter(Boolean);
    if (questoes.length === 0) {
      limparSessaoAtiva();
      atualizarPainelHome();
      return;
    }
    state.sessao = {
      modo: ativa.modo,
      subtipo: ativa.subtipo || '',
      titulo: ativa.titulo,
      questoes,
      indiceAtual: Math.min(ativa.indiceAtual || 0, questoes.length - 1),
      respostas: ativa.respostas || {},
      reveladas: ativa.reveladas || {},
      marcadasRevisao: ativa.marcadasRevisao || {},
      tempoRestanteSegundos: ativa.tempoRestanteSegundos || CONFIG_EDITAL.duracaoSegundos
    };
    mostrarView('quiz');
    renderizarQuestaoAtual();
    iniciarTimer();
  });

  el('btn-discard-session').addEventListener('click', () => {
    limparSessaoAtiva();
    atualizarPainelHome();
    mostrarToast('Sessão anterior descartada.');
  });

  // Controles da questão
  el('btn-open-texto').addEventListener('click', abrirModalTexto);
  el('btn-zoom-image').addEventListener('click', abrirModalZoom);
  el('btn-toggle-map').addEventListener('click', abrirGradeQuestoes);

  el('btn-flag-review').addEventListener('click', () => {
    const q = state.sessao.questoes[state.sessao.indiceAtual];
    state.sessao.marcadasRevisao[q.id] = !state.sessao.marcadasRevisao[q.id];
    persistirSessaoAtual();
    renderizarQuestaoAtual();
  });

  el('btn-prev-q').addEventListener('click', () => {
    if (state.sessao.indiceAtual > 0) {
      state.sessao.indiceAtual -= 1;
      persistirSessaoAtual();
      renderizarQuestaoAtual();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });

  el('btn-next-q').addEventListener('click', () => {
    if (state.sessao.indiceAtual < state.sessao.questoes.length - 1) {
      state.sessao.indiceAtual += 1;
      persistirSessaoAtual();
      renderizarQuestaoAtual();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });

  el('btn-exit-quiz').addEventListener('click', () => {
    persistirSessaoAtual();
    pararTimer();
    atualizarPainelHome();
    mostrarView('home');
    mostrarToast('Progresso salvo. Você pode retomar quando quiser.');
  });

  el('btn-finish-quiz').addEventListener('click', () => {
    const total = state.sessao.questoes.length;
    const respondidas = Object.keys(state.sessao.respostas).length;
    const emBranco = total - respondidas;
    if (emBranco > 0) {
      const ok = window.confirm(`Você deixou ${emBranco} ${emBranco === 1 ? 'questão' : 'questões'} em branco. Deseja finalizar mesmo assim?`);
      if (!ok) return;
    }
    finalizarSessao();
  });

  // Resultado
  el('btn-res-home').addEventListener('click', () => {
    atualizarPainelHome();
    mostrarView('home');
  });

  el('res-filter-pills').querySelectorAll('.pill-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      el('res-filter-pills').querySelectorAll('.pill-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.filtroRevisao = btn.dataset.filter;
      renderizarListaRevisao();
    });
  });

  // Modais
  const fecharModais = () => {
    el('modal-texto').hidden = true;
    el('modal-zoom').hidden = true;
    el('modal-map').hidden = true;
  };
  el('btn-close-texto').addEventListener('click', () => { el('modal-texto').hidden = true; });
  el('btn-close-zoom').addEventListener('click', () => { el('modal-zoom').hidden = true; });
  el('btn-close-map').addEventListener('click', () => { el('modal-map').hidden = true; });

  ['modal-texto', 'modal-zoom', 'modal-map'].forEach((id) => {
    el(id).addEventListener('click', (e) => {
      if (e.target === el(id)) el(id).hidden = true;
    });
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') fecharModais();
  });

  el('btn-font-dec').addEventListener('click', () => {
    state.textoFontRem = Math.max(0.85, Number((state.textoFontRem - 0.1).toFixed(2)));
    el('modal-texto-body').style.fontSize = `${state.textoFontRem}rem`;
  });

  el('btn-font-inc').addEventListener('click', () => {
    state.textoFontRem = Math.min(1.45, Number((state.textoFontRem + 0.1).toFixed(2)));
    el('modal-texto-body').style.fontSize = `${state.textoFontRem}rem`;
  });

  // Backup Exportar / Importar
  el('btn-export-data').addEventListener('click', () => {
    const json = exportarBackupJSON();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `backup-simulado-oros-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    mostrarToast('Backup exportado com sucesso!');
  });

  el('input-import-data').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      importarBackupJSON(text);
      atualizarPainelHome();
      mostrarToast('Progresso importado com sucesso!');
    } catch {
      mostrarToast('Erro ao importar: verifique se o arquivo JSON é válido.');
    } finally {
      e.target.value = '';
    }
  });
}

async function iniciarApp() {
  atualizarContagemRegressiva();
  bindEventos();
  try {
    state.banco = await carregarBancoDados();
    atualizarPainelHome();
    mostrarView('home');
  } catch (err) {
    el('loading-message').textContent = `Não foi possível carregar os dados (${err.message}). Se estiver testando localmente, abra por um servidor HTTP (ex.: python -m http.server) ou via GitHub Pages.`;
  }
}

iniciarApp();

export const CONFIG_EDITAL = Object.freeze({
  totalQuestoes: 30,
  valorQuestao: 3.2,
  notaMaxima: 96.0,
  minAcertos: 18,
  notaCorte: 57.6,
  duracaoSegundos: 10800, // 3 horas (180 minutos)
  dataProvaISO: '2026-12-27T08:00:00-03:00',
  dataCartaoISO: '2026-12-23'
});

const ARQUIVOS_DADOS = [
  './data/textos_base.json',
  './data/prova_ico_2025.json',
  './data/portugues_upa.json',
  './data/gerais_oros.json',
  './data/especificas_transito.json'
];

let cacheBanco = null;

function embaralhar(lista) {
  const copia = [...lista];
  for (let i = copia.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copia[i], copia[j]] = [copia[j], copia[i]];
  }
  return copia;
}

function extrairNumeroQuestao(id) {
  const match = String(id).match(/(\d+)$/);
  return match ? Number(match[1]) : 9999;
}

export function calcularNotaOficial(acertos) {
  // Evita imprecisão IEEE-754 (ex.: 3 * 3.2 === 9.600000000000001)
  return Math.round(acertos * 32) / 10;
}

export function formatarNotaBR(valor) {
  return Number(valor).toFixed(1).replace('.', ',');
}

export async function carregarBancoDados(forcarRecarregar = false) {
  if (cacheBanco && !forcarRecarregar) return cacheBanco;

  const respostas = await Promise.all(
    ARQUIVOS_DADOS.map(async (url) => {
      const resp = await fetch(url);
      if (!resp.ok) {
        throw new Error(`Falha ao carregar ${url} (HTTP ${resp.status})`);
      }
      return resp.json();
    })
  );

  const [textosBase, provaIco, portuguesIneditas, geraisIneditas, especificasIneditas] = respostas;

  const textosMap = {};
  for (const texto of textosBase) {
    textosMap[texto.id] = texto;
  }

  const todasQuestoes = [
    ...provaIco,
    ...portuguesIneditas,
    ...geraisIneditas,
    ...especificasIneditas
  ];

  const questoesMap = {};
  for (const q of todasQuestoes) {
    questoesMap[q.id] = q;
  }

  cacheBanco = {
    textosBase,
    textosMap,
    provaIco,
    portuguesIneditas,
    geraisIneditas,
    especificasIneditas,
    todasQuestoes,
    questoesMap
  };

  return cacheBanco;
}

export function gerarProvaIco2025(banco) {
  return [...banco.provaIco].sort((a, b) => extrairNumeroQuestao(a.id) - extrairNumeroQuestao(b.id));
}

function selecionarComCotas(pool, grupos) {
  const escolhidas = [];
  const idsUsados = new Set();

  for (const { filtro, qtd } of grupos) {
    const candidatas = embaralhar(pool.filter((q) => !idsUsados.has(q.id) && filtro(q)));
    for (const q of candidatas.slice(0, qtd)) {
      escolhidas.push(q);
      idsUsados.add(q.id);
    }
  }

  const restantes = embaralhar(pool.filter((q) => !idsUsados.has(q.id)));
  while (escolhidas.length < 10 && restantes.length > 0) {
    const proxima = restantes.shift();
    escolhidas.push(proxima);
    idsUsados.add(proxima.id);
  }

  return escolhidas.slice(0, 10);
}

export function gerarProvaRealOros(banco, opcoes = {}) {
  const { incluirIcoNoSorteio = false } = opcoes;

  const poolPt = incluirIcoNoSorteio
    ? [...banco.portuguesIneditas, ...banco.provaIco.filter((q) => q.disciplina === 'Língua Portuguesa')]
    : [...banco.portuguesIneditas];

  // Agrupa Português por texto_base_id para manter fidelidade total à UPA (10 questões do mesmo texto)
  const blocosPt = {};
  for (const q of poolPt) {
    if (!q.texto_base_id) continue;
    if (!blocosPt[q.texto_base_id]) blocosPt[q.texto_base_id] = [];
    blocosPt[q.texto_base_id].push(q);
  }

  const chavesBlocosCompletos = Object.keys(blocosPt).filter((id) => blocosPt[id].length >= 10);
  const textoSorteadoId = embaralhar(chavesBlocosCompletos)[0];
  const questoesPt = blocosPt[textoSorteadoId]
    .sort((a, b) => extrairNumeroQuestao(a.id) - extrairNumeroQuestao(b.id))
    .slice(0, 10);

  const poolCg = incluirIcoNoSorteio
    ? [...banco.geraisIneditas, ...banco.provaIco.filter((q) => q.disciplina === 'Conhecimentos Gerais')]
    : [...banco.geraisIneditas];

  const isRegional = (q) => /orós|ceará|açude|jaguaribe|castanhão|pecém|patativa|pão de coco|1932|icó/i.test(`${q.assunto_edital} ${q.enunciado}`);
  const isAtualidades = (q) => /atualidades|2025|2026|2027|el niño|raoni|cop30|oscar|brics|ia|lgpd|pni|pnatrans|vacina/i.test(`${q.assunto_edital} ${q.enunciado}`);

  const questoesCg = selecionarComCotas(poolCg, [
    { filtro: isRegional, qtd: 3 },
    { filtro: (q) => !isRegional(q) && isAtualidades(q), qtd: 4 },
    { filtro: (q) => !isRegional(q) && !isAtualidades(q), qtd: 3 }
  ]);

  const poolCe = incluirIcoNoSorteio
    ? [...banco.especificasIneditas, ...banco.provaIco.filter((q) => q.disciplina === 'Conhecimentos Específicos')]
    : [...banco.especificasIneditas];

  const isContran = (q) => /contran|248\/2007|926\/2022|ait|radar/i.test(`${q.assunto_edital} ${q.enunciado}`);
  const isImprobEstatuto = (q) => /improbidade|estatuto|dolo|pad/i.test(`${q.assunto_edital} ${q.enunciado}`);
  const isEticaInterp = (q) => /ética|impessoalidade|relação interpessoal|conflito|feedback|rapport/i.test(`${q.assunto_edital} ${q.enunciado}`);
  const isInfo = (q) => /informática|nuvem|phishing|procv|planilha|correio eletrônico/i.test(`${q.assunto_edital} ${q.enunciado}`);

  const questoesCe = selecionarComCotas(poolCe, [
    { filtro: isContran, qtd: 2 },
    { filtro: isImprobEstatuto, qtd: 1 },
    { filtro: isEticaInterp, qtd: 1 },
    { filtro: isInfo, qtd: 1 },
    { filtro: (q) => !isContran(q) && !isImprobEstatuto(q) && !isEticaInterp(q) && !isInfo(q), qtd: 5 }
  ]);

  return [...questoesPt, ...questoesCg, ...questoesCe];
}

export function listarAssuntosPorDisciplina(banco, disciplina) {
  const conjunto = new Set();
  for (const q of banco.todasQuestoes) {
    if (!disciplina || disciplina === 'todas' || q.disciplina === disciplina) {
      conjunto.add(q.assunto_edital);
    }
  }
  return [...conjunto].sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

export function filtrarTreino(banco, filtros = {}) {
  const {
    disciplina = 'todas',
    assunto = 'todos',
    formato = 'todos',
    apenasPegadinhas = false,
    idsRestritos = null,
    embaralharResultado = true
  } = filtros;

  const restritoSet = Array.isArray(idsRestritos) ? new Set(idsRestritos) : null;

  let resultado = banco.todasQuestoes.filter((q) => {
    if (restritoSet && !restritoSet.has(q.id)) return false;
    if (disciplina !== 'todas' && q.disciplina !== disciplina) return false;
    if (assunto !== 'todos' && q.assunto_edital !== assunto) return false;
    if (formato !== 'todos' && q.formato !== formato) return false;
    if (apenasPegadinhas && !q.alerta_banca) return false;
    return true;
  });

  if (embaralharResultado) {
    if (disciplina === 'Língua Portuguesa') {
      // Mantém agrupamento por texto_base_id mesmo embaralhando a ordem dos textos
      const grupos = {};
      for (const q of resultado) {
        const chave = q.texto_base_id || 'sem-texto';
        if (!grupos[chave]) grupos[chave] = [];
        grupos[chave].push(q);
      }
      resultado = embaralhar(Object.keys(grupos)).flatMap((chave) =>
        grupos[chave].sort((a, b) => extrairNumeroQuestao(a.id) - extrairNumeroQuestao(b.id))
      );
    } else {
      resultado = embaralhar(resultado);
    }
  }

  return resultado;
}

export function avaliarSimulado(questoes, respostas = {}) {
  const resumoDisciplina = {
    especificas: { nome: 'Conhecimentos Específicos', acertos: 0, total: 0, pontos: 0, prioridadeDesempate: 1 },
    portugues: { nome: 'Língua Portuguesa', acertos: 0, total: 0, pontos: 0, prioridadeDesempate: 2 },
    gerais: { nome: 'Conhecimentos Gerais', acertos: 0, total: 0, pontos: 0, prioridadeDesempate: 3 }
  };

  let acertos = 0;
  let erros = 0;
  let emBranco = 0;

  const itensDetalhados = questoes.map((questao, idx) => {
    const marcada = respostas[questao.id] || null;
    const correta = marcada !== null && marcada === questao.gabarito;

    if (marcada === null) {
      emBranco += 1;
    } else if (correta) {
      acertos += 1;
    } else {
      erros += 1;
    }

    let chaveDisc = 'gerais';
    if (questao.disciplina === 'Conhecimentos Específicos') chaveDisc = 'especificas';
    else if (questao.disciplina === 'Língua Portuguesa') chaveDisc = 'portugues';

    resumoDisciplina[chaveDisc].total += 1;
    if (correta) resumoDisciplina[chaveDisc].acertos += 1;

    return {
      numero: idx + 1,
      questao,
      marcada,
      correta
    };
  });

  for (const chave of Object.keys(resumoDisciplina)) {
    resumoDisciplina[chave].pontos = calcularNotaOficial(resumoDisciplina[chave].acertos);
  }

  const total = questoes.length;
  const nota = calcularNotaOficial(acertos);
  const percentual = total > 0 ? Math.round((acertos / total) * 1000) / 10 : 0;
  const aprovada = total === CONFIG_EDITAL.totalQuestoes
    ? acertos >= CONFIG_EDITAL.minAcertos
    : percentual >= 60;

  return {
    total,
    acertos,
    erros,
    emBranco,
    nota,
    notaMaxima: calcularNotaOficial(total),
    percentual,
    aprovada,
    statusTexto: aprovada ? 'APROVADA' : 'DESCLASSIFICADA',
    porDisciplina: resumoDisciplina,
    itensDetalhados
  };
}

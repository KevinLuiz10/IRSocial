import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import PageHeader from "../components/common/PageHeader";
import Loading from "../components/common/Loading";
import ErrorMessage from "../components/common/ErrorMessage";
import MapaRepasses from "../components/repasses/MapaRepasses";
import MapaEstadosSul from "../components/repasses/MapaEstadosSul";
import FonteReceita from "../components/repasses/FonteReceita";
import FundSplitBar, { FundLegend } from "../components/repasses/FundSplitBar";
import { useRequest } from "../hooks/useRequest";
import { listarAnos, listarRepasses, obterResumo } from "../services/repasseService";
import {
  formatarData,
  formatarInteiro,
  formatarMoeda,
  formatarMoedaCompacta,
  formatarNomeMunicipio,
  formatarPercentual,
} from "../utils/format";

const POR_PAGINA = 20;

export default function Transparency() {
  const [params, setParams] = useSearchParams();
  const uf = ["PR", "SC", "RS", "SUL"].includes(params.get("uf")) ? params.get("uf") : "SUL";
  const anos = useRequest(() => listarAnos(uf), `anos-${uf}`);
  const listaAnos = anos.loading ? [] : (anos.data?.anos ?? []);
  const solicitado = Number(params.get("ano"));
  const ano = listaAnos.includes(solicitado) ? String(solicitado) : String(listaAnos[0] ?? "");
  const busca = params.get("busca") ?? "";
  const ordem = params.get("ordem") === "municipio" ? "municipio" : "valor";
  const pagina = Math.max(1, Number(params.get("pagina")) || 1);

  // Qualquer filtro novo volta para a página 1
  function alterarFiltro(chave, valor) {
    setParams(
      (atual) => {
        const novo = new URLSearchParams(atual);
        if (valor) novo.set(chave, valor);
        else novo.delete(chave);
        if (chave !== "pagina") novo.delete("pagina");
        if (chave === "uf") { novo.delete("ano"); novo.delete("busca"); novo.delete("ordem"); }
        return novo;
      },
      // Os filtros ficam na URL (o link pode ser compartilhado), mas mudar
      // um filtro não é trocar de página: mantém a rolagem onde está.
      { replace: chave === "busca", preventScrollReset: true }
    );
  }

  // Ao trocar de página da tabela, volta ao início da tabela (não ao topo do site)
  function irParaPagina(p) {
    alterarFiltro("pagina", p > 1 ? String(p) : "");
    document.getElementById("titulo-lista")?.scrollIntoView({ block: "start" });
  }

  return (
    <>
      <title>Destinações no Sul | IR Social</title>

      <PageHeader eyebrow="Transparência" titulo="Destinações do IR na Região Sul">
        Valores destinados aos fundos da criança e do idoso na declaração do
        Imposto de Renda. Destinação declarada não é comprovante de aplicação
        do recurso em projetos.
        {anos.data?.ultimaAtualizacao && (
          <span className="mt-3 block text-[0.9375rem] text-ink-muted">
            Última atualização dos dados: {formatarData(anos.data.ultimaAtualizacao)}
          </span>
        )}
      </PageHeader>

      <div className="mx-auto max-w-6xl space-y-10 px-4 py-10 sm:px-6">
        <FonteReceita ano={ano || 2026} uf={uf} />

        {uf === "RS" && !anos.loading && anos.data && (listaAnos[0] ?? 0) < 2026 && (
          <p role="status" className="rounded-md border border-amber-400 bg-amber-50 p-4 text-sm text-amber-950">
            O relatório oficial do Rio Grande do Sul de 2026 já existe, mas ainda não
            consta entre os anos importados no IRSocial. Os anos disponíveis abaixo
            são apenas os que estão registrados no banco. Verifique os logs de importação.
          </p>
        )}

        {anos.error && !anos.data ? (
          <ErrorMessage erro={anos.error} onRetry={anos.retry} />
        ) : anos.loading || !anos.data ? (
          <Loading linhas={4} />
        ) : !ano ? (
          <div className="space-y-4 rounded-md border border-line p-6 text-ink-soft">
            <label htmlFor="uf" className="block font-semibold">Estado / Região</label>
            <select id="uf" className="field max-w-xs" value={uf}
              onChange={(e) => alterarFiltro("uf", e.target.value)}>
              <option value="SUL">Região Sul (3 estados)</option>
              <option value="PR">Paraná</option>
              <option value="SC">Santa Catarina</option>
              <option value="RS">Rio Grande do Sul</option>
            </select>
            <p>Nenhum ano com dados oficiais importados nesta seleção. Consulte os logs de importação da Receita.</p>
          </div>
        ) : (
          <>
            <div className="no-print flex flex-wrap items-end gap-4">
              <div>
                <label htmlFor="uf" className="mb-1 block font-semibold">Estado / Região</label>
                <select id="uf" className="field" value={uf}
                  onChange={(e) => alterarFiltro("uf", e.target.value)}>
                  <option value="SUL">Região Sul (3 estados)</option>
                  <option value="PR">Paraná</option>
                  <option value="SC">Santa Catarina</option>
                  <option value="RS">Rio Grande do Sul</option>
                </select>
              </div>
              <div>
              <label htmlFor="ano" className="mb-1 block font-semibold">Ano dos dados</label>
              <select
                id="ano"
                className="field w-32"
                value={ano}
                onChange={(e) => alterarFiltro("ano", e.target.value)}
              >
                {listaAnos.map((a) => (
                  <option key={a} value={a}>{a}</option>
                ))}
              </select>
              </div>
            </div>

            {uf === "SUL" ? <MapaEstadosSul ano={ano} /> : (
              <>
              <ResumoAno ano={ano} uf={uf} />
              <MapaRepasses key={uf} ano={ano} uf={uf} />
              <section aria-labelledby="titulo-lista">
              <h2 id="titulo-lista" className="mb-4 scroll-mt-24 text-2xl font-bold">Municípios de {({ PR: "Paraná", SC: "Santa Catarina", RS: "Rio Grande do Sul" })[uf]} em {ano}</h2>

              <Filtros
                busca={busca}
                ordem={ordem}
                onChange={alterarFiltro}
              />

              <ListaRepasses
                ano={ano}
                uf={uf}
                busca={busca}
                ordem={ordem}
                pagina={pagina}
                onPagina={irParaPagina}
              />
              </section>
              </>
            )}
          </>
        )}
      </div>
    </>
  );
}

function ResumoAno({ ano, uf }) {
  const { data, error, loading, retry } = useRequest(() => obterResumo(ano, uf), `resumo-${uf}-${ano}`);

  if (error) return <ErrorMessage erro={error} onRetry={retry} />;
  if (!data || loading) {
    return (
      <div className="h-[9.5rem]">
        <Loading linhas={3} />
      </div>
    );
  }

  const oficiais = data.percentualFdca != null;
  const indicadores = oficiais ? [
    { rotulo: `Total destinado em ${data.ano}`, valor: formatarMoedaCompacta(data.valorTotal), destaque: true, completo: formatarMoeda(data.valorTotal) },
    { rotulo: "Doações declaradas", valor: formatarInteiro(data.doacoesTotal) },
    { rotulo: "DARFs pagos", valor: formatarMoedaCompacta(data.valorDarf), completo: formatarMoeda(data.valorDarf) },
  ] : [
    { rotulo: `Total destinado em ${data.ano}`, valor: formatarMoedaCompacta(data.valorTotal), destaque: true, completo: formatarMoeda(data.valorTotal) },
    { rotulo: "Criança e Adolescente", valor: formatarMoedaCompacta(data.valorFdca), completo: formatarMoeda(data.valorFdca), cor: "bg-fdca" },
    { rotulo: "Pessoa Idosa", valor: formatarMoedaCompacta(data.valorFdi), completo: formatarMoeda(data.valorFdi), cor: "bg-fdi" },
  ];

  return (
    <section aria-labelledby="titulo-resumo">
      <h2 id="titulo-resumo" className="sr-only">Resumo de {data.ano}</h2>
      <dl className="grid gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-3">
        {indicadores.map((item) => (
          <div key={item.rotulo} className="bg-surface p-5">
            <dt className="flex items-center gap-2 text-[0.9375rem] text-ink-soft">
              {item.cor && <span aria-hidden="true" className={`size-2.5 rounded-sm ${item.cor}`} />}
              {item.rotulo}
            </dt>
            <dd
              className={`mt-1 font-serif font-bold tabular-nums ${item.destaque ? "text-3xl" : "text-2xl"}`}
              title={item.completo || item.valor}
            >
              {item.valor}
            </dd>
          </div>
        ))}
      </dl>
      <div className="mt-4">
        <FundSplitBar fdca={data.valorFdca} fdi={data.valorFdi}
          percentualFdca={data.percentualFdca} percentualFdi={data.percentualFdi}
          valorTotal={data.valorTotal} altura="h-2" />
        {oficiais && <p className="mt-2 text-sm text-ink-soft">
          Criança e Adolescente: {formatarPercentual(data.percentualFdca)} · Pessoa Idosa: {formatarPercentual(data.percentualFdi)}
          <span className="text-ink-muted"> (percentuais divulgados pela Receita)</span>
        </p>}
      </div>
      {data.conciliacao?.divergente && <p className="mt-3 text-sm text-ink-soft" role="note">
        O TOTAL acima foi confirmado no consolidado oficial da Receita por UF.
        A soma das linhas municipais e estadual divulgadas apresenta uma divergência,
        registrada na auditoria da importação; os valores oficiais não foram alterados.
      </p>}
      <p className="mt-2 text-sm text-ink-muted">
        {formatarInteiro(data.municipios)} municípios com dados publicados no ano.
        {oficiais && data.estadualValor > 0 && (
          <span className="block mt-1">O total de {({ PR: "Paraná", SC: "Santa Catarina", RS: "Rio Grande do Sul" })[uf]} inclui também {formatarMoeda(data.estadualValor)}{" "}
            em destinações à linha ESTADUAL ({formatarInteiro(data.estadualDoacoes)} doações),
            apresentada separadamente dos municípios na fonte.</span>
        )}
      </p>
    </section>
  );
}

function Filtros({ busca, ordem, onChange }) {
  // O campo de busca tem estado próprio e só atualiza a URL após uma pausa na digitação
  const [texto, setTexto] = useState(busca);
  const timer = useRef(null);

  // Se a busca mudar por fora (botão voltar, link), o campo acompanha.
  // Ignora a própria digitação, para não apagar um espaço no fim do texto.
  const [buscaAnterior, setBuscaAnterior] = useState(busca);
  if (busca !== buscaAnterior) {
    setBuscaAnterior(busca);
    if (busca !== texto.trim()) setTexto(busca);
  }

  useEffect(() => () => clearTimeout(timer.current), []);

  function digitar(valor) {
    setTexto(valor);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => onChange("busca", valor.trim()), 350);
  }

  return (
    <div className="no-print grid gap-4 border-b border-line pb-6 sm:grid-cols-[1fr_13rem]">
      <div>
        <label htmlFor="busca" className="block text-[0.9375rem] font-semibold">
          Buscar município
        </label>
        <div className="relative mt-1.5">
          <Search
            size={18}
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted"
          />
          <input
            id="busca"
            type="search"
            className="field pl-10"
            placeholder="Ex.: Londrina"
            autoComplete="off"
            value={texto}
            onChange={(e) => digitar(e.target.value)}
          />
        </div>
      </div>

      <div>
        <label htmlFor="ordem" className="block text-[0.9375rem] font-semibold">
          Ordenar por
        </label>
        <select
          id="ordem"
          className="field mt-1.5"
          value={ordem}
          onChange={(e) => onChange("ordem", e.target.value === "municipio" ? "municipio" : "")}
        >
          <option value="valor">Maior valor total</option>
          <option value="municipio">Nome do município</option>
        </select>
      </div>
    </div>
  );
}

function ListaRepasses({ ano, uf, busca, ordem, pagina, onPagina }) {
  const location = useLocation();
  const chave = JSON.stringify({ ano, uf, busca, ordem, pagina });
  const { data, error, loading, retry } = useRequest(
    () => listarRepasses({ ano, uf, busca, ordem: ordem === "municipio" ? "municipio" : "valor_total", pagina, limite: POR_PAGINA }),
    chave
  );

  if (error) return <div className="mt-6"><ErrorMessage erro={error} onRetry={retry} /></div>;
  if (!data || (loading && (data.uf !== uf || data.ano !== Number(ano)))) return <div className="mt-6"><Loading linhas={8} /></div>;

  const { itens, total } = data;
  const paginaAtual = data.pagina;
  const totalPaginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  const inicio = total ? (paginaAtual - 1) * POR_PAGINA + 1 : 0;
  const fim = Math.min(paginaAtual * POR_PAGINA, total);
  const maior = Math.max(...itens.map((i) => i.valorTotal), 0);
  const oficiais = itens.some((i) => i.percentualFdca != null);
  const voltar = { voltar: location.search };

  return (
    <div className={`transition-opacity ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
      <div className="flex flex-wrap items-center justify-between gap-3 py-4">
        <p aria-live="polite" className="text-[0.9375rem] text-ink-soft">
          {total === 0
            ? "Nenhum município encontrado"
            : total === 1
              ? "1 município encontrado"
              : `Mostrando ${inicio}–${fim} de ${formatarInteiro(total)} municípios`}
        </p>
        <FundLegend />
      </div>
      {oficiais && <p className="mb-2 text-xs text-ink-muted">Distribuição percentual entre fundos (valores individuais exatos não publicados nesta fonte).</p>}

      {total === 0 ? (
        <div className="rounded-md border border-dashed border-line-strong p-8 text-center">
          <p className="font-semibold">Nenhum resultado para “{busca}” em {ano}.</p>
          <p className="mt-1 text-ink-soft">
            Confira a grafia ou digite só parte do nome. Pode ser também que o
            município não tenha recebido destinações nesse ano.
          </p>
        </div>
      ) : (
        <>
          {/* Telas médias e grandes: tabela */}
          <table className="hidden w-full border-collapse text-left md:table">
            <caption className="sr-only">
              Repasses aos fundos por município em {ano}, página {paginaAtual} de {totalPaginas}
            </caption>
            <thead>
              <tr className="border-b-2 border-ink text-sm text-ink-soft">
                <th scope="col" className="py-2 pr-4 font-semibold">Município</th>
                <th scope="col" className="w-[26%] py-2 pr-4 font-semibold">
                  <span className="sr-only">Distribuição entre os fundos</span>
                </th>
                <th scope="col" className="py-2 pr-4 text-right font-semibold">Criança e Adolescente{oficiais ? " (%)" : ""}</th>
                <th scope="col" className="py-2 pr-4 text-right font-semibold">Pessoa Idosa{oficiais ? " (%)" : ""}</th>
                <th scope="col" className="py-2 text-right font-semibold">Total</th>
              </tr>
            </thead>
            <tbody>
              {itens.map((item) => (
                <tr key={item.municipioId} className="border-b border-line hover:bg-surface">
                  <th scope="row" className="py-3 pr-4 font-medium">
                    <Link to={`/transparencia/${item.municipioId}`} state={voltar}>
                      {formatarNomeMunicipio(item.municipio, item.uf)}
                    </Link>
                  </th>
                  <td className="py-3 pr-4">
                    <FundSplitBar fdca={item.valorFdca} fdi={item.valorFdi}
                      percentualFdca={item.percentualFdca} percentualFdi={item.percentualFdi}
                      valorTotal={item.valorTotal} maximo={maior} />
                  </td>
                  <td className="py-3 pr-4 text-right tabular-nums">{oficiais ? formatarPercentual(item.percentualFdca) : formatarMoeda(item.valorFdca)}</td>
                  <td className="py-3 pr-4 text-right tabular-nums">{oficiais ? formatarPercentual(item.percentualFdi) : formatarMoeda(item.valorFdi)}</td>
                  <td className="py-3 text-right font-semibold tabular-nums">{formatarMoeda(item.valorTotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          {/* Celulares: lista */}
          <ul className="divide-y divide-line border-y border-line md:hidden">
            {itens.map((item) => (
              <li key={item.municipioId} className="py-4">
                <div className="flex items-baseline justify-between gap-3">
                  <Link to={`/transparencia/${item.municipioId}`} state={voltar} className="font-semibold">
                    {formatarNomeMunicipio(item.municipio, item.uf)}
                  </Link>
                  <span className="font-semibold tabular-nums">{formatarMoeda(item.valorTotal)}</span>
                </div>
                <div className="mt-2">
                  <FundSplitBar fdca={item.valorFdca} fdi={item.valorFdi}
                      percentualFdca={item.percentualFdca} percentualFdi={item.percentualFdi}
                      valorTotal={item.valorTotal} maximo={maior} />
                </div>
                <dl className="mt-2 flex flex-wrap gap-x-5 text-sm text-ink-soft">
                  <div className="flex gap-1">
                    <dt>Criança:</dt>
                    <dd className="tabular-nums">{oficiais ? formatarPercentual(item.percentualFdca) : formatarMoeda(item.valorFdca)}</dd>
                  </div>
                  <div className="flex gap-1">
                    <dt>Idoso:</dt>
                    <dd className="tabular-nums">{oficiais ? formatarPercentual(item.percentualFdi) : formatarMoeda(item.valorFdi)}</dd>
                  </div>
                </dl>
              </li>
            ))}
          </ul>

          {totalPaginas > 1 && (
            <nav aria-label="Paginação" className="no-print mt-6 flex items-center justify-between gap-3">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={paginaAtual <= 1}
                onClick={() => onPagina(paginaAtual - 1)}
              >
                <ChevronLeft size={18} aria-hidden="true" />
                Anterior
              </button>
              <span className="text-[0.9375rem] text-ink-soft">
                Página {paginaAtual} de {totalPaginas}
              </span>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={paginaAtual >= totalPaginas}
                onClick={() => onPagina(paginaAtual + 1)}
              >
                Próxima
                <ChevronRight size={18} aria-hidden="true" />
              </button>
            </nav>
          )}
        </>
      )}
    </div>
  );
}

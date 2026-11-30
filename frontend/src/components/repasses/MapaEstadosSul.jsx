import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import ParanaMap from "./ParanaMap";
import Loading from "../common/Loading";
import ErrorMessage from "../common/ErrorMessage";
import { useRequest } from "../../hooks/useRequest";
import { listarEstados, carregarMalha } from "../../services/repasseService";
import { formatarInteiro, formatarMoeda, formatarData } from "../../utils/format";
import { calcularLimites, corDaFaixa, faixaDoValor } from "../../utils/mapa";

// A visão SUL usa EXCLUSIVAMENTE os 3 totais oficiais publicados por UF.
// Não agrega municípios nem divide o SVG em cidades.
export default function MapaEstadosSul({ ano }) {
  const navegar = useNavigate();
  const geometria = useRequest(() => carregarMalha("SUL"), "malha-sul-estadual");
  const consulta = useRequest(() => listarEstados(ano), `estados-sul-${ano}`);
  const [selecionado, setSelecionado] = useState(null);
  const dados = consulta.data?.ano === Number(ano) ? consulta.data : null;
  const malha = geometria.data?.uf === "SUL" ? geometria.data : null;
  const visao = useMemo(() => {
    if (!dados || !malha) return null;
    const porUf = new Map(dados.estados.map((e) => [e.uf, e]));
    const limites = calcularLimites(dados.estados.filter((e) => e.disponivel).map((e) => e.valorTotal));
    const cores = Array.from({ length: limites.length + 1 }, (_, i) =>
      corDaFaixa(i, limites.length + 1, "var(--color-brand)"));
    const estados = malha.estados.map((e) => {
      const registro = porUf.get(e.codigo);
      const valor = registro?.disponivel ? registro.valorTotal : 0;
      return { ...e, valor, faixa: registro?.disponivel ? faixaDoValor(valor, limites) : null };
    });
    return { estados, cores };
  }, [dados, malha]);

  const erro = geometria.error || consulta.error;
  if (erro) return <ErrorMessage titulo="Não foi possível carregar a Região Sul"
    erro={erro} onRetry={geometria.error ? geometria.retry : consulta.retry} />;

  return (
    <section aria-labelledby="titulo-estados" className="space-y-5">
      <div>
        <h2 id="titulo-estados" className="text-2xl font-bold">Região Sul por estado — {ano}</h2>
        <p className="mt-1 text-ink-soft">
          O mapa mostra somente Paraná, Santa Catarina e Rio Grande do Sul.
          Cada valor é o <strong>TOTAL oficial do estado</strong> informado pela Receita, incluindo a linha estadual.
        </p>
      </div>
      {!dados ? <Loading linhas={4} rotulo="Carregando totais estaduais…" /> : (
        <>
          {!dados.completo && <p role="status" className="rounded-md border border-line bg-surface p-4 text-ink-soft">
            Relatórios ainda não importados em {ano}: <strong>{dados.faltando.join(", ")}</strong>.
            Nenhum valor faltante será apresentado como zero ou incluído em uma soma regional incompleta.
          </p>}
          <div className="grid gap-3 sm:grid-cols-3" aria-label="Total oficial de cada estado">
            {dados.estados.map((e) => (
              <div key={e.uf} className={`rounded-lg border p-5 ${selecionado === e.uf ? "border-ink" : "border-line"} bg-surface`}>
                <p className="text-sm font-semibold text-ink-soft">{e.nome} ({e.uf})</p>
                <p className="mt-2 font-serif text-2xl font-bold tabular-nums" title={e.disponivel ? formatarMoeda(e.valorTotal) : "Sem relatório importado"}>
                  {e.disponivel ? formatarMoeda(e.valorTotal) : "Sem dados"}
                </p>
                {e.disponivel && <p className="mt-1 text-sm text-ink-muted">
                  {formatarInteiro(e.doacoesTotal)} doações · {formatarInteiro(e.municipios)} municípios
                </p>}
                {e.disponivel && <p className="mt-1 text-xs text-ink-muted">Atualizado em {formatarData(e.ultimaAtualizacao)}</p>}
                {e.conciliacao?.divergente && <p className="mt-2 text-xs text-ink-muted" role="note">
                  Total confirmado na tabela oficial por UF; a soma dos registros municipais
                  publicados apresenta divergência, registrada na auditoria.
                </p>}
                <Link to={`?uf=${e.uf}&ano=${ano}`} className="mt-3 inline-block text-sm font-semibold underline">
                  Consultar municípios de {e.uf}
                </Link>
              </div>
            ))}
          </div>
        </>
      )}
      <div className="mx-auto max-w-2xl rounded-lg border border-line bg-surface p-4">
        {visao ? (
          <>
            <ParanaMap largura={malha.largura} altura={malha.altura} municipios={visao.estados}
              cores={visao.cores} rotuloMetrica="Valor destinado por estado" nomeRegiao="Região Sul (três estados)"
              textoSemDados="Relatório não importado neste ano"
              selecionado={selecionado} onSelecionar={(uf) => {
                setSelecionado(uf);
                if (uf) navegar(`?uf=${uf}&ano=${ano}`);
              }} />
            <p className="mt-3 text-sm text-ink-muted">Clique em um estado no mapa para consultar seus municípios.</p>
          </>
        ) : <Loading linhas={4} rotulo="Carregando malha estadual do IBGE…" />}
      </div>
      <p className="text-xs text-ink-muted">Malha estadual: IBGE. Totais oficiais por UF: Receita Federal. Esta visão não representa municípios individualmente.</p>
    </section>
  );
}

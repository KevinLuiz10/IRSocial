const NOMES = { PR: "Paraná", SC: "Santa Catarina", RS: "Rio Grande do Sul" };
export default function FonteReceita({ ano = 2026, uf = "PR" }) {
  const estados = uf === "SUL" ? ["PR", "SC", "RS"] : [uf];
  return (
    <p className="rounded-md border border-line bg-surface px-4 py-3 text-sm text-ink-soft">
      <strong>Fontes oficiais:</strong>{" "}
      {estados.map((sigla, i) => (
        <span key={sigla}>
          {i > 0 ? " · " : ""}
          <a className="underline" target="_blank" rel="noopener noreferrer"
            href={`https://servicos.receita.fazenda.gov.br/publico/EstatisticaIRPF/doacoesDIRPF_${sigla}_${ano}.HTML`}>
            Receita Federal — {NOMES[sigla]} ({ano})
          </a>
        </span>
      ))}. As destinações são declaradas pelo endereço do fundo, não necessariamente
      recursos já aplicados em projetos. A divisão FDCA/FDI é percentual arredondada pela Receita.
    </p>
  );
}

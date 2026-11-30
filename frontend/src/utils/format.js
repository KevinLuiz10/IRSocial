import { nomeOficial } from "./municipios";

const moeda = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

const moedaCompacta = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  notation: "compact",
  maximumFractionDigits: 1,
});

const inteiro = new Intl.NumberFormat("pt-BR");

export const formatarMoeda = (valor) => moeda.format(valor ?? 0);
export const formatarMoedaCompacta = (valor) => moedaCompacta.format(valor ?? 0);
export const formatarInteiro = (valor) => inteiro.format(valor ?? 0);

// Percentual já em escala 0–100 (como a Receita publica): 73.7 → "73,7%"
const decimal1 = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export const formatarPercentual = (valor) => `${decimal1.format(valor ?? 0)}%`;

export function formatarData(valor) {
  if (!valor) return "—";
  const data = new Date(valor);
  if (Number.isNaN(data.getTime())) return "—";
  return data.toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
}

// O banco guarda os nomes como a Receita publica: MAIÚSCULAS e sem acento
// ("SAO JOSE DOS PINHAIS"). Para leitura usamos o nome oficial do IBGE
// ("São José dos Pinhais"); se não houver, só ajustamos as maiúsculas.
const CONECTIVOS = new Set(["de", "da", "do", "das", "dos", "e", "d'"]);

export function formatarNomeMunicipio(nome, uf = "PR") {
  if (!nome) return "";
  const oficial = uf === "PR" ? nomeOficial(nome) : null;
  if (oficial) return oficial;
  return nome
    .toLocaleLowerCase("pt-BR")
    .split(" ")
    .map((palavra, i) =>
      i > 0 && CONECTIVOS.has(palavra)
        ? palavra
        : palavra.charAt(0).toLocaleUpperCase("pt-BR") + palavra.slice(1)
    )
    .join(" ");
}

// Converte "1.234,56", "1234.56" ou "1234" em número. Retorna NaN se inválido.
// Sem vírgula, o ponto é lido como separador decimal; por isso "1.234" (ambíguo)
// é rejeitado em vez de virar 1,234 ou 1234 silenciosamente.
export function lerValorMonetario(texto) {
  if (typeof texto !== "string") return NaN;
  const limpo = texto.replace(/[R$\s]/g, "");
  if (!limpo) return NaN;
  const normalizado = limpo.includes(",")
    ? limpo.replace(/\./g, "").replace(",", ".")
    : limpo;
  if (!/^\d+(\.\d{1,2})?$/.test(normalizado)) return NaN;
  return Number(normalizado);
}

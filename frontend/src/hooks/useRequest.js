import { useCallback, useEffect, useRef, useState } from "react";

// Busca dados assíncronos e expõe { data, error, loading, retry }.
// `chave` identifica a requisição: quando muda, uma nova busca é feita.
// Enquanto carrega, `data` mantém o resultado anterior (útil na paginação).
export function useRequest(fetcher, chave) {
  const fetcherRef = useRef(fetcher);
  const [tentativa, setTentativa] = useState(0);
  const [estado, setEstado] = useState({ id: null, data: null, error: null });

  // Combina chave + tentativa: retry() gera um id novo e refaz a busca mesmo com a chave igual.
  const id = `${chave}#${tentativa}`;

  // Guarda sempre a versão mais recente do fetcher sem incluí-lo nas dependências
  // do efeito abaixo (funções inline mudam a cada render e causariam buscas em loop).
  useEffect(() => {
    fetcherRef.current = fetcher;
  });

  useEffect(() => {
    // Descarta respostas de buscas antigas que chegarem depois de uma mais nova
    // (ex.: digitar rápido na busca ou trocar de página antes da resposta).
    let ativo = true;
    fetcherRef.current().then(
      (data) => ativo && setEstado({ id, data, error: null }),
      (error) => ativo && setEstado((anterior) => ({ id, data: anterior.data, error }))
    );
    return () => {
      ativo = false;
    };
  }, [id]);

  const retry = useCallback(() => setTentativa((t) => t + 1), []);

  return {
    data: estado.data,
    error: estado.id === id ? estado.error : null,
    loading: estado.id !== id,
    retry,
  };
}

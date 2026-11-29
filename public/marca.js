// Marca e ícones da Escala Certa, compartilhados pelo painel, pelo admin e pelo link do funcionário.

// Logo: quatro dias da semana; o último é a folga, em âmbar.
export function logo({ altura = 28, animacao = '' } = {}) {
  const largura = Math.round(altura * 1.25);
  const id = 'g' + Math.random().toString(36).slice(2, 8);
  return `<svg class="logo-svg ${animacao ? 'anima-' + animacao : ''}" width="${largura}" height="${altura}" viewBox="0 0 40 32" aria-hidden="true">
    <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4f6ef0"/><stop offset="1" stop-color="#141c3d"/></linearGradient></defs>
    <rect class="barra-l" x="1" y="4" width="8" height="26" rx="3" fill="url(#${id})"/>
    <rect class="barra-l" x="11" y="4" width="8" height="26" rx="3" fill="url(#${id})"/>
    <rect class="barra-l" x="21" y="4" width="8" height="26" rx="3" fill="url(#${id})"/>
    <rect class="barra-l" x="31" y="4" width="8" height="26" rx="3" fill="#f3b33d"/>
  </svg>`;
}

const CAMINHOS = {
  escalas: ['M4 6.5A1.5 1.5 0 0 1 5.5 5h13A1.5 1.5 0 0 1 20 6.5v12a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5z', 'M4 10h16', 'M8 3v4', 'M16 3v4', 'M8 14h2', 'M14 14h2'],
  equipe: ['M5 8a4 4 0 1 0 8 0a4 4 0 1 0-8 0', 'M2.5 20.5c.6-3.6 3.3-6 6.5-6s5.9 2.4 6.5 6', 'M16 5.5a3.2 3.2 0 0 1 0 6', 'M18.5 14.8c1.7.8 2.8 2.9 3 5.2'],
  turnos: ['M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0', 'M12 7v5l3.5 2'],
  empresas: ['M4 21V5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v16', 'M15 9.5h4a1 1 0 0 1 1 1V21', 'M2 21h20', 'M8 8h3', 'M8 12h3', 'M8 16h3'],
  configuracoes: ['M4 7h9', 'M19 7h1', 'M4 17h3', 'M13 17h7', 'M14 7a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0', 'M7 17a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0'],
  sair: ['M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3', 'M10 16.5 14.5 12 10 7.5', 'M14.5 12H3.5'],
  recolher: ['M14.5 6 8.5 12l6 6'],
  expandir: ['M9.5 6l6 6-6 6'],
  mais: ['M12 5v14', 'M5 12h14'],
  whats: ['M4 20l1.3-3.9A8 8 0 1 1 8 18.8z', 'M9 9.5c0 3 2.5 5.5 5.5 5.5'],
};

export function icone(nome, tamanho = 20) {
  return `<svg width="${tamanho}" height="${tamanho}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="icone-svg">${(CAMINHOS[nome] || []).map((d) => `<path d="${d}"/>`).join('')}</svg>`;
}

export const AURORA = '<div class="aurora" aria-hidden="true"><i></i><i></i><i></i><i></i></div>';

// luz de vidro que acompanha o cursor
export function luz(el) {
  el.addEventListener('mousemove', (e) => {
    const r = el.getBoundingClientRect();
    el.style.setProperty('--mx', `${e.clientX - r.left}px`);
    el.style.setProperty('--my', `${e.clientY - r.top}px`);
  });
}

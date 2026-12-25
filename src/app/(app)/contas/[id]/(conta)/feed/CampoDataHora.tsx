"use client";

import { useState } from "react";

// Campo de data e horário com botão de OK (pedido do Victor em 08/12/2026):
// no celular o seletor do navegador fechava sem confirmar e não ficava claro
// se a data tinha sido salva. Aqui ele escolhe o dia e a hora e só vale depois
// de tocar em "OK". O valor continua no mesmo formato de antes
// ("AAAA-MM-DDTHH:mm", horário de São Paulo), então o resto da tela não muda.
function formatar(valor: string): string {
  const [d, h] = valor.split("T");
  if (!d || !h) return "";
  const [ano, mes, dia] = d.split("-");
  return `${dia}/${mes}/${ano} às ${h.slice(0, 5)}`;
}

function hojeSP(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

export default function CampoDataHora({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (valor: string) => void;
  disabled?: boolean;
}) {
  const [aberto, setAberto] = useState(false);
  const [data, setData] = useState("");
  const [hora, setHora] = useState("");

  function abrir() {
    const [d, h] = value ? value.split("T") : ["", ""];
    setData(d || "");
    setHora(h ? h.slice(0, 5) : "");
    setAberto(true);
  }

  const completo = !!data && !!hora;
  const jaPassou = completo && new Date(`${data}T${hora}:00-03:00`).getTime() <= Date.now();

  function confirmar() {
    if (!completo || jaPassou) return;
    onChange(`${data}T${hora}`);
    setAberto(false);
  }

  return (
    <div className="w-full sm:w-1/2">
      <button
        type="button"
        onClick={abrir}
        disabled={disabled}
        className="flex min-h-[44px] w-full items-center justify-between rounded-xl border border-slate-300 bg-white px-3 text-left text-sm disabled:opacity-60"
      >
        <span className={value ? "text-slate-900" : "text-slate-400"}>
          {value ? formatar(value) : "Escolher data e horário"}
        </span>
        <span className="text-xs text-brand-600">{value ? "Alterar" : ""}</span>
      </button>

      {aberto && (
        <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div className="grid grid-cols-2 gap-2">
            <label className="block min-w-0">
              <span className="mb-1 block text-xs font-medium text-slate-500">Dia</span>
              <input
                type="date"
                value={data}
                min={hojeSP()}
                onChange={(e) => setData(e.target.value)}
                className="h-11 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 text-sm"
              />
            </label>
            <label className="block min-w-0">
              <span className="mb-1 block text-xs font-medium text-slate-500">Horário</span>
              <input
                type="time"
                value={hora}
                onChange={(e) => setHora(e.target.value)}
                className="h-11 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 text-sm"
              />
            </label>
          </div>

          {jaPassou && <p className="mt-2 text-xs text-red-600">Esse horário já passou — escolha um horário futuro.</p>}

          <div className="mt-3 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setAberto(false)}
              className="min-h-[44px] rounded-xl px-4 text-sm text-slate-600 hover:bg-slate-100"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={confirmar}
              disabled={!completo || jaPassou}
              className="min-h-[44px] rounded-xl bg-brand-600 px-6 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
            >
              OK
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

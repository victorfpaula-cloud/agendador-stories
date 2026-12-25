"use client";

import { createContext, useContext } from "react";

export type ContaDoMenu = { id: string; name: string; ig_username: string | null; is_active: boolean; avatar_url: string | null };

// Lista de contas que o AppShell já recebe do servidor, disponível para qualquer
// peça dentro dele (ex.: trocar de conta pelo nome) sem outra consulta.
export const ContextoContas = createContext<ContaDoMenu[]>([]);

export const useContas = () => useContext(ContextoContas);

"use client";

import { createContext, useContext, useState, type ReactNode } from "react";

export type Point = { latitude: string; longitude: string };
export type Entry = Point & { address: string; instructions: string };
export type Destination = Entry & { confirmation: string };

type Selection = {
  selection: Destination | null;
  select: (destination: Destination | null) => void;
};
const DestinationContext = createContext<Selection | null>(null);

// Only survives client navigation within this tab. Session changes reload the tree.
export function DestinationProvider({ children }: { children: ReactNode }) {
  const [selection, select] = useState<Destination | null>(null);
  return <DestinationContext.Provider value={{ selection, select }}>{children}</DestinationContext.Provider>;
}

export function useDestination() {
  const context = useContext(DestinationContext);
  if (!context) throw new Error("Missing destination provider");
  return context;
}

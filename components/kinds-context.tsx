"use client";

import { createContext, useContext } from "react";

export const KindsContext = createContext<Record<string, string>>({});
export const useKinds = () => useContext(KindsContext);

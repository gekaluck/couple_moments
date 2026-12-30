"use client";

import { createContext, useContext } from "react";

export const SpaceTimeZone = createContext("UTC");
export const useSpaceTimeZone = () => useContext(SpaceTimeZone);

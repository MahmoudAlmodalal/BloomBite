import { Suspense } from "react";
import { Settlements } from "../settlements";

export default function Page() {
  return <Suspense><Settlements payouts={false}/></Suspense>;
}

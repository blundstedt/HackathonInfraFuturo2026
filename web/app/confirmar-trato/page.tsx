import type { Metadata } from "next";
import { RevisionComprador } from "./revision";

export const metadata: Metadata = {
  title: "Revisar trato | Acordao",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function ConfirmarTrato() {
  return <main className="mx-auto max-w-xl px-5 py-10">
    <h1 className="mb-5 text-3xl font-bold">Revisar el trato</h1>
    <RevisionComprador />
  </main>;
}

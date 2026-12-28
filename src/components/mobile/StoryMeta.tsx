export function Initial({ name, mine }: { name: string; mine: boolean }) {
  return (
    <span aria-hidden="true" className={`grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold ${mine ? "bg-[#fac0aa] text-[#84301c]" : "bg-[#b7dcd6] text-[#175450]"}`}>
      {name[0]?.toUpperCase()}
    </span>
  );
}

export function photoCount(count: number) {
  return `${count} ${count === 1 ? "photo" : "photos"}`;
}

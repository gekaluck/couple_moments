export default function SettingsLoading() {
  return (
    <div className="mx-auto w-full max-w-lg md:max-w-2xl" aria-busy="true" aria-label="Loading settings">
      <div className="skeleton mb-3 h-10 w-32" />
      <div className="skeleton h-[74px] rounded-[19px]" />
      <div className="skeleton mb-2 mt-4 h-6 w-24" />
      <div className="skeleton h-52 rounded-[19px]" />
      <div className="skeleton mb-2 mt-4 h-6 w-32" />
      <div className="skeleton h-40 rounded-[19px]" />
    </div>
  );
}

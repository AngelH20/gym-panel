import { Bone, SkeletonHeader, SkeletonListCard, SkeletonPage } from "../../Skeleton";

/** Esqueleto del resumen del mes: aparece al entrar y al cambiar de mes. */
export default function MonthLoading() {
  return (
    <SkeletonPage>
      <SkeletonHeader withActions />
      <div className="card p-5 space-y-3">
        <Bone className="h-5 w-32" />
        <Bone className="h-3 w-24" />
        <Bone className="h-10 w-48" />
        <Bone className="h-24 w-full" />
      </div>
      <SkeletonListCard rows={6} />
    </SkeletonPage>
  );
}

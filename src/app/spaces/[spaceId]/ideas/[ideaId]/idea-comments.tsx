import DetailComments, { type DetailCommentsProps } from "@/components/mobile/DetailComments";

type Props = Omit<DetailCommentsProps, "target" | "targetId"> & { ideaId: string };

export default function IdeaComments({ ideaId, ...props }: Props) {
  return <DetailComments {...props} target="idea" targetId={ideaId} />;
}

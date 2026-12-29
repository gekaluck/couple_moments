import DetailComments, { type DetailCommentsProps } from "@/components/mobile/DetailComments";

type Props = Omit<DetailCommentsProps, "target" | "targetId"> & { eventId: string };

export default function EventComments({ eventId, ...props }: Props) {
  return <DetailComments {...props} target="event" targetId={eventId} />;
}

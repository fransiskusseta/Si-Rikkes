import { Link } from "react-router-dom";
import { identityNextStep } from "../lib/identify";

export function IdentityFollowUp(props: {
  eventId: string;
  participantId: string;
  role: string;
  stationCode: string | null;
}) {
  const step = identityNextStep(props.role, props.stationCode);
  if (step.kind === "blocked") {
    return <p role="alert">{step.message}</p>;
  }
  return (
    <div role="status">
      <p>{step.note}</p>
      <div className="row">
        {step.stations.map((code) => (
          <Link key={code} to={`/kegiatan/${props.eventId}/p/${props.participantId}/${code}`} state={{ confirmed: true }}>
            Buka {code}
          </Link>
        ))}
      </div>
    </div>
  );
}

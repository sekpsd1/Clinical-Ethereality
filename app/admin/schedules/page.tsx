import { lookupAdminBookingReference } from "@/features/admin/schedules/booking-reference-lookup";
import { AdminSchedules } from "@/features/admin/AdminSchedules";
import { getAdminSchedules } from "@/features/admin/schedules/queries";

export default async function AdminSchedulesPage({
  searchParams
}: {
  searchParams: Promise<{
    edit?: string;
    date?: string;
    doctor?: string;
    view?: string;
    reference?: string | string[];
  }>;
}) {
  const params = await searchParams;
  const [data, bookingReference] = await Promise.all([
    getAdminSchedules({ date: params.date, doctorId: params.doctor, view: params.view }),
    lookupAdminBookingReference(params.reference)
  ]);

  return <AdminSchedules data={data} editSlotId={params.edit} bookingReference={bookingReference} />;
}

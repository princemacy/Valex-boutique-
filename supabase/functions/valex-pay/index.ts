Deno.serve((req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  }
  return new Response(
    JSON.stringify({
      error: "legacy_payment_disabled",
      message: "Le paiement individuel est retiré. Utilisez le checkout central VAlex.",
    }),
    {
      status: 410,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    },
  );
});

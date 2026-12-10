update public.media_assets
set publish_bucket = case
  when id in (
    '60352559-317d-4062-84d8-146cc8321847'::uuid,
    'e2aab387-d70c-477a-b083-ab0987b00866'::uuid
  ) then 'shop-logos'
  when id in (
    '75edb320-e15c-4518-8371-768109f2fff1'::uuid,
    'af4445b3-fe87-49de-aeef-d4764c1ecbdf'::uuid,
    '188e8a86-2954-4329-b47f-8e267b0915c9'::uuid,
    'da4cd89b-27af-4fb0-892a-cd38e386f5cb'::uuid
  ) then 'product-images'
  else publish_bucket
end
where bucket='media-staging' and status='pending'
  and id in (
    '60352559-317d-4062-84d8-146cc8321847'::uuid,
    'e2aab387-d70c-477a-b083-ab0987b00866'::uuid,
    '75edb320-e15c-4518-8371-768109f2fff1'::uuid,
    'af4445b3-fe87-49de-aeef-d4764c1ecbdf'::uuid,
    '188e8a86-2954-4329-b47f-8e267b0915c9'::uuid,
    'da4cd89b-27af-4fb0-892a-cd38e386f5cb'::uuid
  );

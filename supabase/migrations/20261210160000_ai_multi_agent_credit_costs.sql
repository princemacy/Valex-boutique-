-- Multi-agent text requests now execute a mandatory security review, one or more
-- isolated specialists, and a general reporter. Keep the additional provider
-- calls reflected in the server-side credit-cost bands; never subsidize them silently.
-- Low complexity: security + one specialist + reporter = 3 calls.
-- Medium/high complexity includes additional specialists and quality review.
update public.credit_costs
set cost_min = case code
  when 'buyer_question' then 3
  when 'buyer_support' then 3
  when 'buyer_translate' then 3
  when 'seller_question' then 3
  when 'seller_moderate' then 3
  when 'seller_fraud_scan' then 3
  when 'buyer_visual_search' then 5
  when 'buyer_macy' then 4
  when 'seller_macy' then 4
  when 'photo_light_enhance' then 3
  when 'photo_new_scene' then 6
  when 'photo_pro_background' then 4
  when 'photo_protected_retouch' then 8
  when 'photo_three_variants' then 13
  when 'photo_remove_bg' then 2
  else cost_min
end,
cost_max = case code
  when 'buyer_question' then 6
  when 'buyer_support' then 6
  when 'buyer_translate' then 6
  when 'seller_question' then 6
  when 'seller_moderate' then 6
  when 'seller_fraud_scan' then 6
  when 'buyer_visual_search' then 7
  when 'buyer_macy' then 6
  when 'seller_macy' then 6
  when 'photo_light_enhance' then 3
  when 'photo_new_scene' then 6
  when 'photo_pro_background' then 4
  when 'photo_protected_retouch' then 8
  when 'photo_three_variants' then 13
  when 'photo_remove_bg' then 2
  else cost_max
end
where active = true
  and code in (
    'buyer_question',
    'buyer_support',
    'buyer_translate',
    'seller_question',
    'seller_moderate',
    'seller_fraud_scan',
    'buyer_visual_search',
    'buyer_macy',
    'seller_macy',
    'photo_light_enhance',
    'photo_new_scene',
    'photo_pro_background',
    'photo_protected_retouch',
    'photo_three_variants',
    'photo_remove_bg'
  );

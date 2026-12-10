-- Multi-agent text requests now execute a mandatory security review, one or more
-- isolated specialists, and a general reporter. Keep the additional provider
-- calls visible in the public credit-cost range; never subsidize them silently.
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
  else cost_min
end,
cost_max = case code
  when 'buyer_question' then 5
  when 'buyer_support' then 5
  when 'buyer_translate' then 5
  when 'seller_question' then 5
  when 'seller_moderate' then 5
  when 'seller_fraud_scan' then 5
  when 'buyer_visual_search' then 7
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
    'buyer_visual_search'
  );

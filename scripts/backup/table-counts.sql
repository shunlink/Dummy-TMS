-- Row counts for nightly backup email / manifest (ops-meaningful tables).
SELECT 'User' AS table_name, COUNT(*)::bigint AS row_count FROM "User"
UNION ALL SELECT 'Client', COUNT(*)::bigint FROM "Client"
UNION ALL SELECT 'Vendor', COUNT(*)::bigint FROM "Vendor"
UNION ALL SELECT 'Driver', COUNT(*)::bigint FROM "Driver"
UNION ALL SELECT 'Vehicle', COUNT(*)::bigint FROM "Vehicle"
UNION ALL SELECT 'Indent', COUNT(*)::bigint FROM "Indent"
UNION ALL SELECT 'Trip', COUNT(*)::bigint FROM "Trip"
UNION ALL SELECT 'ClientInvoice', COUNT(*)::bigint FROM "ClientInvoice"
UNION ALL SELECT 'VendorPayment', COUNT(*)::bigint FROM "VendorPayment"
UNION ALL SELECT 'DocumentAttachment', COUNT(*)::bigint FROM "DocumentAttachment"
UNION ALL SELECT 'StoredFile', COUNT(*)::bigint FROM "StoredFile"
UNION ALL SELECT 'AdvanceRequest', COUNT(*)::bigint FROM "AdvanceRequest"
ORDER BY table_name;
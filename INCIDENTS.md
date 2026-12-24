
**INCIDENTS**
**1. Late-night leads missing from the morning digest**
*How it was found:* I tested leads created at the first and last millisecond of an IST calendar day while the server timezone was set to UTC. This helped me check whether the morning digest included the entire previous day.

*Cause:* The start of the date range was created without a timezone offset. On a UTC server, JavaScript treated midnight as UTC midnight instead of IST midnight, so some leads were left out.

*Fix:* I added the explicit +05:30 offset to both boundaries. The digest now covers the full previous day in IST, regardless of the server’s timezone.

The fix and initial regression test were added in commit 8d000b6 (Fix IST digest window on UTC servers). I added the boundary inclusion test in b4e2b87. The tests are in test/digest.test.js.


**2. Today’s lead counter reset on the live site**
*How it was found:* I traced the dashboard counter back to the /api/stats response. I also tested the endpoint with a lead already saved in the database, as would happen after a server restart.

*Cause:* The counter was stored in memory and increased only when that server process created a lead. After a restart or deployment, it could show zero even though the leads were still in the database.

*Fix:* I changed /api/stats to count leads directly from the database on each request. The query uses SQLite’s +05:30 conversion to count leads for the current IST day.

This change was made in b4e2b87. The regression test is today counter includes persisted leads when the server starts in test/leads.test.js.


**3. The leads list slowed down as the number of leads grew**
*How it was found:* I reviewed the list endpoint and found that it repeated database lookups for every lead returned.

*Cause:* The main query already fetched the owner and note count, but the mapping step fetched both again. That added two extra database reads per lead.

*Fix:* I removed the repeated lookups and used the values from the original query. I also added indexes for team and date ordering and for note lookups in 004_lead_list_and_submission_indexes.sql.

**4. Managers saw leads from another team in the leads list**
*How it was found:* The user selector was switched between sales and accounts managers, and the leads shown in the UI were checked.

*Cause:* The list query needed to apply the signed-in manager’s team when selecting leads.

*Fix:* The leads list now uses `leadScope`, which limits managers to leads in their own team. The behavior was confirmed in the UI by switching managers.


**5. Existing notes appeared empty after the migration**
*How it was found:* I created a note in the older format and opened the lead details. The note had text in body, but the UI showed it as empty.

*Cause:* The detail query read only the new content column. Some older rows still had valid text in body and a null value in content.

*Fix:* I changed the query to use COALESCE(content, body) so it falls back to the legacy text when content is null. New note writes continue to fill both columns during the transition.

The regression test is lead detail falls back to legacy note body when content is empty.


**6. Retrying an enquiry created duplicate leads and emails**
*How it was found:* I sent the same enquiry twice with the same submission_id and checked how many leads and thank-you emails were created.

*Cause:* The form already sent a stable submission_id, but the API didn’t use it to recognize retries. Each POST created a new lead and sent another email. The Send button also remained available while the request was in progress.

*Fix:* I used submission_id to return the original lead on a retry and added a partial unique index to prevent duplicate IDs in the database. I also disabled the Send button while the request is in progress.
The regression test is retrying the same enquiry does not create a duplicate lead or email in test/leads.test.js.

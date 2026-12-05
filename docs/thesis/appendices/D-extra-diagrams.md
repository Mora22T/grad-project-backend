# Appendix D: Additional Diagrams

This appendix contains two diagrams that support Chapters 3 and 5 but were left out of the main text to keep the chapters short.

{fig:backend-layers} shows the layers of the back end. A request passes through the middleware that checks the session, the role, the strict schema and the rate limit, reaches a controller that shapes the response, and then a service that applies the business rules. Services call the forecast engine and the parameterised SQL queries, and both reach the database. The same services are used by every role, so a rule such as the best attempt per course is written once.

![{fig:backend-layers} Layers of the back end](figures/backend-layers.png)

{fig:seq-signin} shows how a student signs in and opens a page. The student enters only the university ID, the server refuses the request if the student has graduated or transferred, creates the account on the first sign-in, and sets an httpOnly cookie. On each later request the server reads the role and the session version from the database, so a role or a sign-out takes effect at once.

![{fig:seq-signin} Sequence diagram: student sign-in and a page request](figures/seq-signin.png)

# Writes the made-up example mailbox (all addresses use the reserved .example domain).
import base64, os, quopri
from email.utils import formatdate
from datetime import datetime, timezone, timedelta
AEDT = timezone(timedelta(hours=11))
OUT = os.path.join(os.path.dirname(__file__), '..', 'examples', 'demo-mail')
ME = 'Sam <sam@home.example>'
def d(day, h, m=0): return formatdate(datetime(2026, 11 if day > 2 else 12, day, h, m, tzinfo=AEDT).timestamp(), localtime=False).replace('-0000', '+0000')
msgs = []
def add(frm, subj, body, date, mid, to=ME, labels='Inbox', extra='', ctype='text/plain; charset=utf-8', enc=None, reply=None):
    h = [f'From: {frm}', f'To: {to}', f'Subject: {subj}', f'Date: {date}', f'Message-ID: <{mid}>', f'X-Gmail-Labels: {labels}', 'MIME-Version: 1.0']
    if reply: h += [f'In-Reply-To: <{reply}>', f'References: <{reply}>']
    if extra: h += extra.strip().split('\n')
    if enc == 'base64': body = base64.encodebytes(body.encode()).decode(); h += [f'Content-Type: {ctype}', 'Content-Transfer-Encoding: base64']
    elif enc == 'qp-latin1': body = quopri.encodestring(body.encode('latin-1')).decode('ascii'); h += [f'Content-Type: {ctype}', 'Content-Transfer-Encoding: quoted-printable']
    else: h += [f'Content-Type: {ctype}']
    msgs.append(('\n'.join(h) + '\n\n' + body.strip() + '\n', date))
UNSUB = 'List-Unsubscribe: <mailto:unsubscribe@{0}>\nList-Id: <news.{0}>'
# School
add('"Patel, Anita" <a.patel@school.example>', 'Science excursion permission note', '''Hi Sam,

The Year 7 science excursion to the museum is on Thursday 10 December.
Please bring the signed permission note by Friday. Could you also let me know if you need a packed lunch?

Thanks,
Ms Patel
Science teacher''', d(30, 8, 40), 'sci1@school.example', labels='Inbox,Important')
add('Mr Nguyen <j.nguyen@school.example>', 'Maths test moved', '''Hi everyone,

Just a heads up: the maths test on fractions has moved to 10 March 2027. Revise chapters 4 and 5.

Mr Nguyen''', d(26, 15, 5), 'math1@school.example', to='Year 7 Maths <y7maths@school.example>')
add('Riverside School <newsletter@school.example>', 'Term 4 newsletter: carnival, concert and holidays', '''Riverside School newsletter, week 8.

The end-of-year concert is on 15 December in the hall. Holidays start 18 December.
The school swimming carnival photos are now on the website.''', d(27, 16), 'nl8@school.example', labels='Inbox,Category Updates', extra=UNSUB.format('school.example'))
add('Sam <sam@home.example>', 'Maths tutor time', '''Hi Mr Lee, can we move tutoring to 4pm on Tuesday? Thanks, Sam''', d(24, 18), 'tut1@home.example', to='Mr Lee <tutor@learn.example>', labels='Sent')
add('Mr Lee <tutor@learn.example>', 'Re: Maths tutor time', '''Sure, 4pm Tuesday is fine.

On Tue, 24 Nov 2026 at 6:00 pm, Sam <sam@home.example> wrote:
> Hi Mr Lee, can we move tutoring to 4pm on Tuesday?''', d(24, 19), 'tut2@learn.example', reply='tut1@home.example')
add('Sam <sam@home.example>', 'Re: Maths tutor time', '''Great, thanks! See you then.''', d(24, 20), 'tut3@home.example', to='Mr Lee <tutor@learn.example>', labels='Sent', reply='tut2@learn.example')
# Sport / swim
add('Coach Kim <coach@swimclub.example>', 'Club championships entries close Wednesday', '''Hi Sam,

Entries for the club championships on 14 February close this Wednesday.
Please confirm your events by Wednesday: 100 free, 50 fly and 200 IM?
Remember to pack goggles and a spare race cap.

Coach Kim''', d(1, 7, 30), 'swim1@swimclub.example', labels='Inbox,Important')
add('Swim Club <news@swimclub.example>', 'Swim club news: new lane times', '''Swim club news.

From next week, squad lanes start at 5:30 am. The pool is closed on 25 December.
Great results at the carnival, everyone!''', d(28, 9), 'swimnl@swimclub.example', extra=UNSUB.format('swimclub.example'), labels='Inbox,Category Updates')
# Moto
add('Coach Riley <riley@moto.example>', 'Saturday session', '''Hi Sam,

Can you come at 8am on Saturday? We'll work on corners and starts.''', d(30, 10), 'ride1@moto.example')
add('Sam <sam@home.example>', 'Re: Saturday session', '''Yes, see you there!''', d(30, 12), 'ride2@home.example', to='Coach Riley <riley@moto.example>', labels='Sent', reply='ride1@moto.example')
add('Coach Riley <riley@moto.example>', 'Re: Saturday session', '''Great. Bring your gloves and goggles.
Can you also send me your race number by Thursday?

Riley
--
Riley Moto Coaching''', d(30, 13), 'ride3@moto.example', reply='ride2@home.example')
add('Uncle Dave <dave@family.example>', 'Trailer for the race', '''Hey mate,

I can drop the bike trailer off on Sunday. Does 10am suit?

Dave''', d(1, 19, 15), 'trailer1@family.example')
add('Dirt Bike Shop <service@bikeshop.example>', 'Booking confirmed: bike service', '''Your bike service is booked for Tuesday 8 December at 9:00 am.
We'll change the oil and air filter. Reply to this email to change your booking.''', d(29, 11), 'svc1@bikeshop.example', extra='Auto-Submitted: auto-generated')
# Receipts
add('Gear Shop <orders@gearshop.example>', 'Your order #10457 — tax invoice', '''Thanks for your order!

Order #10457
Riding gloves (M)     A$49.95
Goggles               A$40.00
Total paid: A$89.95 (incl. GST)

Track your parcel in your account.''', d(25, 14), 'ord1@gearshop.example', extra='Auto-Submitted: auto-generated')
add('Game Store <no-reply@gamestore.example>', 'Your receipt from Game Store', '''<html><body><h2>Receipt</h2><p>Rocket Kart soundtrack</p><p>Total: $4.99</p><p>Paid with gift card</p></body></html>''',
    d(29, 20), 'rcpt1@gamestore.example', ctype='text/html; charset=utf-8', enc='base64')
# Promotions
add('Helmet Hub <deals@helmethub.example>', '40% off helmets this weekend only', '''<html><body><h1>Weekend sale!</h1><p>Get 40% off all helmets and gloves. Limited time — shop now.</p><p><a href="https://helmethub.example/unsub">Unsubscribe</a></p></body></html>''',
    d(1, 6), 'promo1@helmethub.example', ctype='text/html; charset=utf-8', enc='base64', extra=UNSUB.format('helmethub.example'), labels='Inbox,Category Promotions')
add('Game Store <deals@gamestore.example>', 'Black Friday: up to 70% off games', '''Black Friday deals are here. Save up to 70% on top games. Use code KART10 for an extra 10% off. Offer ends Monday.''',
    d(27, 7), 'promo2@gamestore.example', extra=UNSUB.format('gamestore.example'), labels='Inbox,Category Promotions')
# Newsletters
add('Dev Weekly <hello@devweekly.example>', 'This week in game dev: physics tips', '''Dev Weekly, issue 112.

1. Five tips for kart physics that feel great.
2. How to playtest with friends.
3. A free sprite pack.''', d(30, 6), 'dev112@devweekly.example', extra=UNSUB.format('devweekly.example'))
add('Café Science <news@cafescience.example>', 'Science café: volcanoes night', '''Bienvenue! Our next science café is about volcanoes. Entry is free and there's hot chocolate.''',
    d(28, 12), 'cafe1@cafescience.example', ctype='text/plain; charset=iso-8859-1', enc='qp-latin1', extra=UNSUB.format('cafescience.example'))
# Spam-ish
add('Prize Centre <winner@claim-prizes.example>', 'CONGRATULATIONS!!! You have WON a $1000 gift card', '''Dear winner, you have been selected! Click here to claim your $1000 gift card now. Act fast, offer expires in 24 hours.''',
    d(1, 3), 'spam1@claim-prizes.example', labels='Spam')
add('Account Security <security@paypa1-support.example>', 'Urgent: your account will be suspended', '''We noticed unusual activity. Verify your account now or it will be suspended. Enter your password at the link below.''',
    d(2, 2), 'phish1@paypa1-support.example')
# Other / personal
add('Jordan <jordan@friends.example>', 'Game night?', '''Hey! Are you free Saturday night for game night? I want to playtest Rocket Kart again. Bring your controller.''', d(2, 9, 20), 'game1@friends.example')
add('Game Platform <no-reply@gameplatform.example>', 'Your password was changed', '''The password for your Game Platform account was changed. If this was you, you can ignore this email.''', d(23, 21), 'pw1@gameplatform.example', extra='Auto-Submitted: auto-generated')

with open(os.path.join(OUT, 'example-mailbox.mbox'), 'w', newline='\n', encoding='utf-8') as f:
    for n, (raw, date) in enumerate(msgs):
        dt = datetime.strptime(date[5:25], '%d %b %Y %H:%M:%S').strftime('%a %b %d %H:%M:%S +0000 %Y')
        body = '\n'.join(('>' + l if l.startswith('From ') else l) for l in raw.split('\n'))
        f.write(f'From 17{n:010d}@xxx {dt}\n{body}\n')
# one .eml with an attachment (the permission note as a PDF stub)
eml = '''From: "Patel, Anita" <a.patel@school.example>
To: Sam <sam@home.example>
Subject: =?UTF-8?Q?Permission_note_=E2=80=94_museum_excursion?=
Date: ''' + d(30, 8, 45) + '''
Message-ID: <sci2@school.example>
In-Reply-To: <sci1@school.example>
References: <sci1@school.example>
MIME-Version: 1.0
Content-Type: multipart/mixed; boundary="b1"

--b1
Content-Type: text/plain; charset=utf-8

Here is the permission note to print and sign. Return it by Friday please.
--b1
Content-Type: application/pdf; name="permission-note.pdf"
Content-Disposition: attachment; filename="permission-note.pdf"
Content-Transfer-Encoding: base64

JVBERi0xLjQKJUV4YW1wbGUgb25seQo=
--b1--
'''
open(os.path.join(OUT, 'example-permission-note.eml'), 'w', newline='\r\n').write(eml)
print(len(msgs), 'messages')

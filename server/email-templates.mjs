const dateFormat = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
  hour: 'numeric', minute: '2-digit', timeZoneName: 'short'
})

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[character])

function layout({ origin, name, subject, paragraphs, action, href }) {
  const safeOrigin = escapeHtml(origin)
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(subject)}</title>
  <!--[if !mso]><!-->
  <style>
    @font-face { font-family:Poppins; font-weight:400; src:url('${safeOrigin}/media/poppins-latin-400-normal.woff2') format('woff2'); }
    @font-face { font-family:Poppins; font-weight:700; src:url('${safeOrigin}/media/poppins-latin-700-normal.woff2') format('woff2'); }
  </style>
  <!--<![endif]-->
  <style>@media only screen and (max-width: 480px) { .email-pad { padding: 24px !important; } }</style>
</head>
<body style="margin:0;padding:0;background:#F5F4FB;color:#1E1B4B;font-family:Poppins,Arial,Helvetica,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#F5F4FB" style="background:#F5F4FB;">
    <tr><td align="center" style="padding:24px 12px;">
      <!--[if mso]><table role="presentation" width="560" align="center"><tr><td><![endif]-->
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">
        <tr><td style="padding:0 4px 16px;">
          <table role="presentation" cellpadding="0" cellspacing="0"><tr>
            <td><img src="${safeOrigin}/media/slotin-email-logo.png" width="104" height="104" alt="SlotIn" style="display:block;border:0;border-radius:12px;"></td>
          </tr></table>
        </td></tr>
        <tr><td class="email-pad" bgcolor="#FFFFFF" style="padding:36px;background:#FFFFFF;border:1px solid #E5DEF5;border-top:4px solid #7c3aed;border-radius:12px;overflow-wrap:anywhere;font-family:Poppins,Arial,Helvetica,sans-serif;">
          <h1 style="margin:0 0 20px;font-size:26px;line-height:1.3;color:#1e1b4b;">${escapeHtml(subject)}</h1>
          <p style="margin:0 0 12px;font-size:16px;line-height:1.6;">Hi ${escapeHtml(name)},</p>
          ${paragraphs.map(paragraph => `<p style="margin:0 0 12px;font-size:16px;line-height:1.6;">${escapeHtml(paragraph).replace(/\r?\n/g,'<br>')}</p>`).join('\n          ')}
          <table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:14px;"><tr>
            <td bgcolor="#7c3aed" style="background:#7c3aed;border-radius:8px;mso-padding-alt:14px 22px;">
              <a data-mc-track="off" href="${escapeHtml(href)}" style="display:inline-block;padding:14px 22px;font:bold 15px Poppins,Arial,Helvetica,sans-serif;color:#FFFFFF;text-decoration:none;">${escapeHtml(action)}</a>
            </td>
          </tr></table>
          <p style="margin:20px 0 0;font-size:13px;line-height:1.6;color:#514867;">Button unavailable? <a data-mc-track="off" href="${escapeHtml(href)}" style="color:#7c3aed;text-decoration:underline;">Open this link</a>.</p>
        </td></tr>
        <tr><td align="center" style="padding:20px 8px;font:13px/1.6 Poppins,Arial,Helvetica,sans-serif;color:#514867;">
          SlotIn &middot; Find your game in Kerala<br>
          <a data-mc-track="off" href="${safeOrigin}/privacy-policy" style="color:#7c3aed;">Privacy policy</a>
        </td></tr>
      </table>
      <!--[if mso]></td></tr></table><![endif]-->
    </td></tr>
  </table>
</body>
</html>
`
}

export const authEmails = {
  verify: {
    subject: 'Verify your SlotIn email', action: 'Verify email', path: '/verify-email',
    paragraphs: ['Confirm your email address to finish setting up your SlotIn account.', 'If you did not create a SlotIn account, you can ignore this email.']
  },
  reset: {
    subject: 'Reset your SlotIn password', action: 'Choose a new password', path: '/reset-password',
    paragraphs: ['Use this one-time link to choose a new password for your SlotIn account.', 'If you did not request a reset, you can ignore this email.']
  }
}

export function renderSupabaseTemplate(kind) {
  const template = authEmails[kind]
  return layout({ ...template, origin: '{{ .SiteURL }}', name: '{{ with .Data.name }}{{ . }}{{ else }}there{{ end }}',
    href: `{{ .SiteURL }}${template.path}#token_hash={{ .TokenHash }}` })
}

export function renderEmail(kind, { origin, name, data }) {
  const { title, id, startsAt, reason } = data
  const date = startsAt ? `Scheduled for ${dateFormat.format(new Date(startsAt))}.` : ''
  const match = `/matches/${encodeURIComponent(id)}`
  const templates = {
    welcome: {
      subject: 'Welcome to SlotIn', action: 'Explore matches', path: '/explore',
      paragraphs: ['Your SlotIn account is ready. Discover local games and find people to play with.']
    },
    match_joined: {
      subject: 'Your match spot is confirmed', action: 'View match', path: match,
      paragraphs: [`You’re on the roster for ${title}.`, date, 'Check the listing for venue and equipment details before you go.']
    },
    match_hosted: {
      subject: 'Your match was submitted', action: 'View your submission', path: match,
      paragraphs: [`We received your request to host ${title}.`, date, 'Your match is pending review. We’ll email you when the review is complete.']
    },
    match_approved: {
      subject: 'Your match is approved', action: 'View your listing', path: match,
      paragraphs: [`${title} is approved and your listing is published.`, date]
    },
    match_rejected: {
      subject: 'Your match needs changes', action: 'Review your match', path: match,
      paragraphs: [`${title} was not approved.`, reason, 'Update the listing to submit it for another review.']
    },
    match_cancelled: {
      subject: 'Match cancelled', action: 'View My Matches', path: '/my-matches',
      paragraphs: [`${title} has been cancelled. Please update your plans.`]
    },
    reminder: {
      subject: 'Your match is coming up', action: 'Check match details', path: match,
      paragraphs: [`Your upcoming match is ${title}.`, date, 'Check the listing for any last-minute changes.']
    },
    pool_joined: {
      subject: 'You joined a newcomer pool', action: 'View your pool', path: `/newcomer-pools/${encodeURIComponent(id)}`,
      paragraphs: [`Your spot in ${title} is confirmed.`, date, 'Visit the pool page for details and updates.']
    },
    admin_test: {
      subject: 'SlotIn email test', action: 'Open admin settings', path: '/admin/settings',
      paragraphs: ['Your SlotIn application email reached this inbox.']
    },
    venue_request_update: {
      subject:title, action:'Open My Venue Requests', path:'/my-matches?tab=venue-requests',
      paragraphs:[`There is an update for ${data.name}. Sign in to view the review details and any saved match drafts.`]
    },
    new_device: {
      subject:'New sign-in to SlotIn',action:'Review security',path:'/settings/security',
      paragraphs:[`A sign-in used ${data.browser??'an unknown browser'} on ${data.device?.toLowerCase()??'an unknown device'}.`,'Review your sessions if this was unexpected.']
    },
    password_changed: {
      subject:'Your SlotIn password changed',action:'Review security',path:'/settings/security',
      paragraphs:['Your account password was updated. Contact support if this was unexpected.']
    },
    email_changed: {
      subject:'Your SlotIn email address changed',action:'Contact support',path:'/contact',
      paragraphs:['Your account email address was updated. Contact support if this was unexpected.']
    },
    verify_address: {
      subject:'Confirm your new SlotIn email',action:'Confirm new email',path:data.path,
      paragraphs:['This link is valid for one hour. Confirm your new address before using it to sign in.','If you did not request this change, ignore this email.']
    },
    support_received: {
      subject: `New SlotIn Support Request – ${data.ticket_number}`, action: 'Open support request',
      path: `/admin/support?ticket=${encodeURIComponent(id)}`,
      paragraphs: ['New Support Request',`Ticket ID: ${data.ticket_number}`,`Full Name: ${data.full_name}`,
        `Email Address: ${data.email}`,`Category: ${data.category}`,`Subject: ${data.subject}`,
        `Submission Date and Time: ${data.created_at ? dateFormat.format(new Date(data.created_at)) : ''}`,`Message:\n${data.message}`]
    },
    support_ack: {
      subject: 'We received your message – SlotIn Support', action: 'Contact SlotIn', path: '/contact',
      paragraphs: ['Thank you for contacting SlotIn.','We have received your message and our team will review your enquiry.',
        `Your reference number is ${data.ticket_number}. Please keep it for future communication.`,
        'Regards,\nTeam SlotIn\nFind Your Game. Meet Your Team.']
    },
    support_reply: {
      subject: `SlotIn Support – ${data.ticket_number}`, action: 'Contact SlotIn', path: '/contact',
      paragraphs: [`Reference number: ${data.ticket_number}`,data.reply,'Regards,\nTeam SlotIn']
    }
  }
  const { subject, action, path, paragraphs } = templates[kind]
  const href = new URL(path, origin).href
  const content = paragraphs.filter(Boolean)
  return {
    subject,
    html: layout({ origin, name, subject, paragraphs: content, action, href }),
    text: [`Hi ${name},`, ...content, `${action}: ${href}`, `SlotIn · Privacy policy: ${origin}/privacy-policy`].join('\n\n')
  }
}

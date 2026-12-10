export interface HelpEntry {
  title: string;
  group: 'Navigation' | 'Home' | 'New post' | 'Calendar' | 'Post by hand' | 'Bio & links' | 'Results' | 'Other screens' | 'Settings';
  what: string;
  when: string;
  next?: string;
  undo?: string;
}

/**
 * Single source of truth for all (i) InfoTip help popovers and the searchable Help page.
 * Rule: plain English only, concise (40 words max across what/when/next/undo).
 */
export const HELP_TEXT = {
  // Navigation & Global
  'nav.home': {
    title: 'Home',
    group: 'Navigation',
    what: 'Shows items needing your attention today and upcoming posts.',
    when: 'Start here when opening Brand Studio.',
  },
  'nav.newPost': {
    title: 'New post',
    group: 'Navigation',
    what: 'Step-by-step builder for feed posts, carousels, Stories, and Reels.',
    when: 'Use when creating a fresh social media draft.',
    next: 'Sends your draft for manager approval.',
  },
  'nav.articles': {
    title: 'Articles',
    group: 'Navigation',
    what: 'Write, approve, and publish long-form guides to your website blog.',
    when: 'Use for SEO articles and backlink tracking.',
  },
  'nav.calendar': {
    title: 'Calendar',
    group: 'Navigation',
    what: 'Monthly, weekly, and list view of every draft, scheduled, and live post.',
    when: 'Use to review, approve, edit, or check post status.',
  },
  'nav.postByHand': {
    title: 'Post by hand',
    group: 'Navigation',
    what: 'Holds approved Reels and Stories that need manual upload in Instagram.',
    when: 'Open when putting up Reels with trending music or stickers.',
  },
  'nav.festivals': {
    title: 'Festivals & products',
    group: 'Navigation',
    what: 'Plan festival extra posting slots and turn Shopify products into drafts.',
    when: 'Use ahead of holidays, sales, or new batch launches.',
  },
  'nav.enquiries': {
    title: 'Enquiries',
    group: 'Navigation',
    what: 'Inbox of customer leads from your bio page and web forms.',
    when: 'Check daily to follow up with interested buyers or students.',
  },
  'nav.bioLinks': {
    title: 'Bio page & links',
    group: 'Navigation',
    what: 'Edit your public link-in-bio mini-site and create tracked short links.',
    when: 'Use to update bio cards or track clicks from posts.',
  },
  'nav.results': {
    title: 'Results',
    group: 'Navigation',
    what: 'Monthly reach, clicks, enquiries, and deliverable quotas per brand.',
    when: 'Use to check performance or download a client PDF report.',
  },
  'nav.settings': {
    title: 'Settings',
    group: 'Navigation',
    what: 'Brand style, posting rules, connected accounts, CMS, team, and system tools.',
    when: 'Use when onboarding a brand or updating rules and tokens.',
  },
  'topbar.brandSwitcher': {
    title: 'Brand switcher',
    group: 'Navigation',
    what: 'Switches the active brand across every screen, or lets you add a brand.',
    when: 'Pick a specific brand before composing or changing settings.',
  },
  'topbar.help': {
    title: 'Help & guides',
    group: 'Navigation',
    what: 'Opens searchable explanations and step-by-step guides.',
    when: 'Click anytime you are unsure what a button or option does.',
  },
  'topbar.showHelpIcons': {
    title: 'Show (i) help icons',
    group: 'Navigation',
    what: 'Turns the small (i) explanation icons on or off across every screen.',
    when: 'Keep on while learning; switch off anytime for a minimal view.',
    undo: 'Switch back on anytime from your profile menu.',
  },
  'topbar.addBrand': {
    title: 'Add brand',
    group: 'Navigation',
    what: 'Opens a 3-step setup wizard to onboard a new client or brand.',
    when: 'Use when starting social management for a new brand.',
  },

  // Status chips
  'status.pending': {
    title: 'Waiting for approval',
    group: 'Calendar',
    what: 'Draft is finished and waiting for a manager to approve it.',
    when: 'Nothing publishes until approved.',
    next: 'Manager can approve for auto-posting or send to Post by hand.',
  },
  'status.scheduled': {
    title: 'Scheduled',
    group: 'Calendar',
    what: 'Approved post queued to publish automatically at its set time.',
    when: 'No action needed unless you want to edit or skip it.',
    undo: 'Edit or skip anytime before the scheduled time.',
  },
  'status.manual_queue': {
    title: 'Post by hand',
    group: 'Calendar',
    what: 'Approved post waiting for a person to upload in Instagram.',
    when: 'Used when adding trending Reels music or Story stickers.',
    next: 'Open Post by hand to download media and mark live.',
  },
  'status.posting': {
    title: 'Posting now',
    group: 'Calendar',
    what: 'Brand Studio is currently uploading this post to social platforms.',
    when: 'Wait a moment and refresh if needed.',
  },
  'status.posted': {
    title: 'Posted',
    group: 'Calendar',
    what: 'Published successfully on all selected social platforms.',
    when: 'Click View links to open the live posts.',
  },
  'status.partial': {
    title: 'Posted on some',
    group: 'Calendar',
    what: 'Went live on at least one platform, but another needs attention.',
    when: 'Open the post to see which platform failed or needs check.',
  },
  'status.failed': {
    title: 'Needs fix',
    group: 'Calendar',
    what: 'Could not publish because of an account token, media, or API error.',
    when: 'Open the post to read the error, fix it, and retry.',
  },
  'status.skipped': {
    title: 'Skipped',
    group: 'Calendar',
    what: 'Removed from the publishing schedule without deleting the draft.',
    when: 'Use when holding a post back.',
    undo: 'Click Restore to move it back to Waiting for approval.',
  },

  // Home
  'home.needsApproval': {
    title: 'Waiting for approval',
    group: 'Home',
    what: 'Counts drafts ready for a manager to review and approve.',
    when: 'Click to open Calendar filtered to pending drafts.',
  },
  'home.postByHand': {
    title: 'To post by hand',
    group: 'Home',
    what: 'Counts approved Reels or Stories waiting for manual upload.',
    when: 'Click to open Post by hand and upload them.',
  },
  'home.enquiries': {
    title: 'New enquiries',
    group: 'Home',
    what: 'Fresh customer leads that have not been contacted yet.',
    when: 'Click to view customer details and follow up.',
  },
  'home.startHere': {
    title: 'Start here checklist',
    group: 'Home',
    what: 'Quick 3-step setup check for your brand.',
    when: 'Complete these once so posting and previews work smoothly.',
  },

  // New Post Wizard
  'composer.title': {
    title: 'Post title',
    group: 'New post',
    what: 'Internal name to help your team recognize this post in Calendar.',
    when: 'Never shown publicly to followers.',
  },
  'composer.format.feed': {
    title: 'Picture post',
    group: 'New post',
    what: 'A single static image banner for feed timelines.',
    when: 'Best for offers, announcements, and LinkedIn updates.',
  },
  'composer.format.carousel': {
    title: 'Carousel',
    group: 'New post',
    what: 'Multi-slide swipeable images or tips.',
    when: 'Best for step-by-step guides and product lookbooks.',
  },
  'composer.format.story': {
    title: 'Story (9:16)',
    group: 'New post',
    what: 'Tall 24-hour update for Instagram and Facebook only.',
    when: 'Best for flash deals, polls, and behind-the-scenes clips.',
  },
  'composer.format.reel': {
    title: 'Reel / Short (9:16)',
    group: 'New post',
    what: 'Vertical short video (9:16) up to 45 seconds.',
    when: 'Best for discovery on Instagram Reels, Facebook, and YouTube Shorts.',
    next: 'Reels needing Instagram music route to Post by hand.',
  },
  'composer.platform': {
    title: 'Platform selection',
    group: 'New post',
    what: 'Picks which social channels receive this post.',
    when: 'Greyed-out platforms do not support the format you picked.',
  },
  'composer.media': {
    title: 'Media upload',
    group: 'New post',
    what: 'Checks your image or video size, ratio, and length automatically.',
    when: 'Upload your final exported graphic or video here.',
  },
  'composer.trackedLink': {
    title: 'Tracked link',
    group: 'New post',
    what: 'A short link that counts clicks, then opens your page or WhatsApp.',
    when: 'Attach one per post to see which post brings enquiries.',
  },
  'composer.caption': {
    title: 'Post caption',
    group: 'New post',
    what: 'Text published with your post. Checks hashtag limits and first-line length.',
    when: 'Keep your opening hook under 125 characters so it stays visible.',
  },
  'composer.writeWithAi': {
    title: 'Write with AI',
    group: 'New post',
    what: 'Generates captions locally using your connected AI CLI with zero API billing.',
    when: 'Click after adding a title to draft captions automatically.',
  },
  'composer.importPack': {
    title: 'Import posts from file',
    group: 'New post',
    what: 'Loads a social-pack.json folder created by the Brand Studio plugin.',
    when: 'Use when importing batches of ready graphics and captions.',
    next: 'Adds imported posts as Waiting for approval.',
  },
  'composer.scheduleTime': {
    title: 'Date & time (IST)',
    group: 'New post',
    what: 'Target India time when this post should go live.',
    when: 'Tap a Best time chip or pick a custom slot.',
  },
  'composer.postByHand': {
    title: 'Post by hand',
    group: 'New post',
    what: 'For Reels needing Instagram music or Story stickers.',
    when: 'Turn on when a human must upload in the Instagram app.',
    next: 'Waits in Post by hand after approval. Nothing posts automatically.',
  },
  'composer.festivalSlot': {
    title: 'Festival extra slot',
    group: 'New post',
    what: 'Lets this day allow extra posts above your normal daily limit.',
    when: 'Check on festival, sale, or admission launch days.',
  },
  'composer.aiImage': {
    title: 'AI-made image',
    group: 'New post',
    what: 'Flags media created with AI rather than real product photography.',
    when: 'Checked against brands that require real product photos only.',
  },
  'composer.checklist': {
    title: 'Quality checklist',
    group: 'New post',
    what: 'Brand rules to verify before submitting. Must-fix rules block sending.',
    when: 'Tick every Must-fix box once verified.',
  },
  'composer.submit': {
    title: 'Send for approval',
    group: 'New post',
    what: 'Submits your draft to managers for review.',
    when: 'Click once all Must-fix rules pass.',
    next: 'Moves to Calendar as Waiting for approval.',
  },

  // Calendar & Approval
  'calendar.view': {
    title: 'Calendar view',
    group: 'Calendar',
    what: 'Switch between Month grid, Week timeline, or List view.',
    when: 'Use Month to check spacing; List to review captions.',
  },
  'calendar.approveAuto': {
    title: 'Approve',
    group: 'Calendar',
    what: 'Says this post is good to go and queues it for auto-posting.',
    when: 'Click when copy, media, and time look right.',
    next: 'Publishes automatically at the scheduled time.',
    undo: 'Edit or skip anytime before it goes out.',
  },
  'calendar.approveManual': {
    title: 'Approve, post by hand',
    group: 'Calendar',
    what: 'Approves the post and assigns it to the Poster queue.',
    when: 'Use for Reels needing Instagram music or Story stickers.',
    next: 'Appears in Post by hand for manual upload.',
  },
  'calendar.publishNow': {
    title: 'Publish now',
    group: 'Calendar',
    what: 'Sends this approved post to social APIs immediately.',
    when: 'Use only when you want it live right now instead of waiting.',
    undo: 'Cannot be undone once published to social platforms.',
  },
  'calendar.edit': {
    title: 'Edit post',
    group: 'Calendar',
    what: 'Opens this post in the step-by-step editor with all fields loaded.',
    when: 'Use to fix text, time, audio cue, or media.',
  },
  'calendar.skip': {
    title: 'Skip post',
    group: 'Calendar',
    what: 'Holds this post out of the schedule without deleting it.',
    when: 'Use when cancelling or postponing a draft.',
    undo: 'Click Restore later to bring it back.',
  },

  // Post by hand
  'poster.audioCue': {
    title: 'Music / audio cue',
    group: 'Post by hand',
    what: 'Tells the Poster which trending song to pick inside Instagram.',
    when: 'Copy or pick a preset before uploading the Reel.',
  },
  'poster.markPosted': {
    title: 'Mark as posted',
    group: 'Post by hand',
    what: 'Marks this item live after you upload it on Instagram.',
    when: 'Paste the live post URL (optional) and click once uploaded.',
    next: 'Moves post to Posted so it counts in Results.',
  },
  'poster.gbpChecklist': {
    title: 'Google Business weekly tasks',
    group: 'Post by hand',
    what: 'Tracks weekly photo, offer, and review tasks for each branch.',
    when: 'Resets every Monday while automated API access is pending.',
  },

  // Bio & Links
  'bio.publishToggle': {
    title: 'Page visibility',
    group: 'Bio & links',
    what: 'Turns your public link-in-bio page on or off.',
    when: 'Turn on when ready to share your bio link on Instagram.',
    undo: 'Switch off anytime to hide the page.',
  },
  'bio.newLink': {
    title: 'New tracked link',
    group: 'Bio & links',
    what: 'Creates a /l/ short link for WhatsApp chat or website clicks.',
    when: 'Use to measure which posts drive real customer clicks.',
  },

  // Results
  'results.downloadPdf': {
    title: 'Download PDF',
    group: 'Results',
    what: 'Opens print/PDF view formatted cleanly for client sharing.',
    when: 'Use at month-end to share performance with stakeholders.',
  },
  'results.refreshNumbers': {
    title: 'Refresh numbers',
    group: 'Results',
    what: 'Pulls latest Reach, Likes, and Views from connected Meta & YouTube accounts.',
    when: 'Click anytime before saving a snapshot or reviewing ROI.',
  },
  'results.saveSnapshot': {
    title: 'Save this month’s report',
    group: 'Results',
    what: 'Stores a frozen monthly snapshot for month-over-month comparisons.',
    when: 'Use at the end of a campaign or month.',
  },

  // Other screens
  'enquiries.add': {
    title: 'Add enquiry',
    group: 'Other screens',
    what: 'Logs a phone, walk-in, or manual customer enquiry into the inbox.',
    when: 'Use when tracking leads received outside the bio form.',
  },
  'articles.new': {
    title: 'New article',
    group: 'Other screens',
    what: 'Opens the distraction-free article editor checked against word rules.',
    when: 'Use to draft buying guides, tutorials, or roadmaps.',
  },
  'festivals.event': {
    title: 'Season event',
    group: 'Other screens',
    what: 'Adds extra daily posting capacity on festival or batch launch dates.',
    when: 'Use before busy seasonal campaigns.',
  },
  'festivals.shopifyDraft': {
    title: 'Shopify product draft',
    group: 'Other screens',
    what: 'Turns a Shopify product into a pending post and Pinterest pin.',
    when: 'Sold-out items are skipped automatically.',
  },

  // Settings
  'settings.pausePosting': {
    title: 'Pause posting',
    group: 'Settings',
    what: 'Stops all automatic publishing for this brand immediately.',
    when: 'Turn on while testing tokens or during sensitive events.',
    undo: 'Switch back on anytime; waiting posts resume on schedule.',
  },
  'settings.connectAccount': {
    title: 'Connect social account',
    group: 'Settings',
    what: 'Opens a guided 3-step drawer to link a social page or channel.',
    when: 'Use to connect Instagram, Facebook, LinkedIn, YouTube, or Pinterest.',
  },
  'settings.rulebookSave': {
    title: 'Save brand rules',
    group: 'Settings',
    what: 'Saves changes and creates the next rulebook version.',
    when: 'Click after updating style, checklists, or schedule rules.',
  },
  'settings.cms': {
    title: 'Website for articles',
    group: 'Settings',
    what: 'Connects GitHub Pages, Shopify Blog, or NERDIT writer key for publishing.',
    when: 'Set up once per brand that has a blog.',
  },
  'settings.shopifyWebhook': {
    title: 'Shopify product sync',
    group: 'Settings',
    what: 'Connects live Shopify product webhooks to auto-create drafts.',
    when: 'Shown for Shopify brands when setting up automatic catalog posts.',
  },
  'settings.reportEmails': {
    title: 'Monthly report emails',
    group: 'Settings',
    what: 'Sets client email addresses and optional Resend or webhook delivery.',
    when: 'Reports send automatically on the 1st of each month.',
  },
  'settings.teamInvite': {
    title: 'Invite team member',
    group: 'Settings',
    what: 'Creates an account with global or per-brand access and an invite link.',
    when: 'Use when onboarding a new Poster, writer, or manager.',
  },
  'settings.systemBridge': {
    title: 'System & AI CLI bridge',
    group: 'Settings',
    what: 'Configures your local AI drafting bridge and shows storage mode.',
    when: 'Admins use this to pick Codex, Claude, or Gemini locally.',
  },
  'settings.googleWorkspace': {
    title: 'Google Drive & Sheets automation',
    group: 'Settings',
    what: 'Syncs reports, posts, and articles to Google Sheets and stores images/clips/Reels in Drive.',
    when: 'Paste your Sheet link, Drive folder link, and Google OAuth tokens to automate.',
  },
} as const satisfies Record<string, HelpEntry>;

export type HelpId = keyof typeof HELP_TEXT;

/**
 * INSIDETHEIOM STUDIO — PHASE 3 & 4 WRITE API EXTENSION
 *
 * Add/replace this as StudioGraphicsApi.gs alongside Code.gs and StudioApi.gs.
 *
 * - Preserves all existing functions in Code.gs and StudioApi.gs
 * - Validates STUDIO_API_SECRET from Script Properties on every POST
 * - Safely appends missing optional columns (supporting_text, rejection_reason, updated_at)
 *   without deleting, renaming, or overwriting existing columns or data
 * - Never overwrites NEWS records
 * - Never triggers or enables social media publishing
 */

var ALLOWED_POST_STATUSES = {
  DRAFT: true,
  NEEDS_REVIEW: true,
  APPROVED: true,
  REJECTED: true
};

function doPost(e) {
  try {
    var rawBody = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    var payload = JSON.parse(rawBody);

    var providedSecret = String(payload.secret || '');
    var expectedSecret = PropertiesService
      .getScriptProperties()
      .getProperty('STUDIO_API_SECRET');

    if (!expectedSecret) {
      return studioPostJson_({
        ok: false,
        error: 'STUDIO_API_SECRET is not configured in Script Properties.'
      });
    }

    if (!providedSecret || providedSecret !== expectedSecret) {
      return studioPostJson_({
        ok: false,
        error: 'Unauthorized request.'
      });
    }

    var action = String(payload.action || '').trim();

    switch (action) {
      case 'save_graphic':
        return handleSaveGraphic_(payload);
      case 'update_post_graphic':
        return handleUpdatePostGraphic_(payload);
      case 'save_media_record':
        return handleSaveMediaRecord_(payload);
      case 'delete_media_record':
        return handleDeleteMediaRecord_(payload);
      case 'save_discovered_news':
        return handleSaveDiscoveredNews_(payload);
      case 'update_post':
        return handleUpdatePost_(payload);
      case 'upsert_post_for_article':
        return handleUpsertPostForArticle_(payload);
      case 'set_post_status':
        return handleSetPostStatus_(payload);
      case 'enqueue_post':
        return handleEnqueuePost_(payload);
      case 'update_queue_schedule':
        return handleUpdateQueueSchedule_(payload);
      case 'record_publish_result':
        return handleRecordPublishResult_(payload);
      case 'save_analytics_snapshots':
        return handleSaveAnalyticsSnapshots_(payload);
      case 'save_automation_settings':
        return handleSaveAutomationSettings_(payload);
      case 'append_automation_log':
        return handleAppendAutomationLog_(payload);
      case 'upsert_automation_job':
        return handleUpsertAutomationJob_(payload);
      case 'acquire_automation_lock':
        return handleAcquireAutomationLock_(payload);
      case 'release_automation_lock':
        return handleReleaseAutomationLock_(payload);
      case 'save_content_insight':
        return handleSaveContentInsight_(payload);
      case 'save_newsroom_intelligence':
        return handleSaveNewsroomIntelligence_(payload);
      default:
        return studioPostJson_({
          ok: false,
          error: 'Unsupported POST action: ' + action
        });
    }
  } catch (error) {
    return studioPostJson_({
      ok: false,
      error: error && error.message ? error.message : 'Apps Script write error.'
    });
  }
}

/* =====================================================
   1. SAVE GRAPHIC (PHASE 3)
===================================================== */

function handleSaveGraphic_(payload) {
  var postId = String(payload.post_id || '').trim();
  var mimeType = String(payload.mime_type || 'image/png').trim();
  if (mimeType !== 'image/jpeg' && mimeType !== 'image/png') {
    mimeType = 'image/png';
  }
  var ext = mimeType === 'image/jpeg' ? 'jpg' : 'png';
  var fileName = String(payload.file_name || '').trim() || ('insidetheiom-' + postId + '.' + ext);
  var base64Data = String(payload.base64_data || '').trim();

  if (!postId || !base64Data) {
    return studioPostJson_({
      ok: false,
      error: 'post_id and base64_data are required.'
    });
  }

  var folder = getOrCreateStudioGraphicsFolder_();
  var bytes = Utilities.base64Decode(base64Data);
  var blob = Utilities.newBlob(bytes, mimeType, fileName);

  var existingFiles = folder.getFilesByName(fileName);
  while (existingFiles.hasNext()) {
    existingFiles.next().setTrashed(true);
  }

  var file = folder.createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  var graphicUrl = 'https://drive.google.com/uc?export=view&id=' + file.getId();

  var sheet = getSheet_('SOCIAL_POSTS');
  var colMap = ensureColumns_(sheet, ['supporting_text', 'rejection_reason', 'updated_at']);
  var rowIdx = findRowIndexByValue_(sheet, colMap.post_id, postId);

  if (rowIdx === -1) {
    return studioPostJson_({
      ok: false,
      error: 'Post ID not found in SOCIAL_POSTS: ' + postId
    });
  }

  sheet.getRange(rowIdx, colMap.graphic_url + 1).setValue(graphicUrl);
  sheet.getRange(rowIdx, colMap.updated_at + 1).setValue(new Date());

  log_('INFO', 'GRAPHICS', 'Saved graphic for post ' + postId, graphicUrl);

  return studioPostJson_({
    ok: true,
    post_id: postId,
    graphic_url: graphicUrl,
    file_id: file.getId()
  });
}

function handleUpdatePostGraphic_(payload) {
  var postId = String(payload.post_id || '').trim();
  var graphicUrl = String(payload.graphic_url || '').trim();
  if (!postId || !graphicUrl) {
    return studioPostJson_({
      ok: false,
      error: 'post_id and graphic_url are required.'
    });
  }

  var sheet = getSheet_('SOCIAL_POSTS');
  var colMap = ensureColumns_(sheet, ['supporting_text', 'rejection_reason', 'updated_at']);
  var rowIdx = findRowIndexByValue_(sheet, colMap.post_id, postId);

  if (rowIdx === -1) {
    return studioPostJson_({
      ok: false,
      error: 'Post ID not found in SOCIAL_POSTS: ' + postId
    });
  }

  sheet.getRange(rowIdx, colMap.graphic_url + 1).setValue(graphicUrl);
  sheet.getRange(rowIdx, colMap.updated_at + 1).setValue(new Date());
  log_('INFO', 'GRAPHICS', 'Updated graphic_url for post ' + postId, graphicUrl);

  return studioPostJson_({
    ok: true,
    post_id: postId,
    graphic_url: graphicUrl
  });
}

function handleSaveMediaRecord_(payload) {
  var sheet = getSheet_('MEDIA');
  var colMap = ensureColumns_(sheet, [
    'media_id',
    'article_id',
    'file_name',
    'storage_path',
    'image_url',
    'headline',
    'dimensions',
    'storage_provider',
    'upload_status',
    'image_source',
    'permission_status',
    'credit',
    'file_size',
    'mime_type',
    'created_at',
    'updated_at'
  ]);

  var mediaId = String(payload.media_id || '').trim() || ('MED_' + Date.now());
  var storagePath = String(payload.storage_path || '').trim();
  var now = new Date();

  // Check for existing row by media_id or storage_path to avoid duplicates
  var rowIdx = findRowIndexByValue_(sheet, colMap.media_id, mediaId);
  if (rowIdx === -1 && storagePath && colMap.storage_path !== undefined) {
    rowIdx = findRowIndexByValue_(sheet, colMap.storage_path, storagePath);
  }

  if (rowIdx === -1) {
    var totalCols = sheet.getLastColumn();
    var newRow = [];
    for (var i = 0; i < totalCols; i++) newRow.push('');
    if (colMap.media_id !== undefined) newRow[colMap.media_id] = mediaId;
    if (colMap.article_id !== undefined) newRow[colMap.article_id] = String(payload.article_id || '');
    if (colMap.file_name !== undefined) newRow[colMap.file_name] = String(payload.file_name || '');
    if (colMap.storage_path !== undefined) newRow[colMap.storage_path] = storagePath;
    if (colMap.image_url !== undefined) newRow[colMap.image_url] = String(payload.image_url || '');
    if (colMap.headline !== undefined) newRow[colMap.headline] = String(payload.headline || '').slice(0, 240);
    if (colMap.dimensions !== undefined) newRow[colMap.dimensions] = String(payload.dimensions || '1080×1350');
    if (colMap.storage_provider !== undefined) newRow[colMap.storage_provider] = String(payload.storage_provider || 'SUPABASE');
    if (colMap.upload_status !== undefined) newRow[colMap.upload_status] = String(payload.upload_status || 'UPLOADED');
    if (colMap.image_source !== undefined) newRow[colMap.image_source] = String(payload.image_source || 'InsideTheIOM Studio');
    if (colMap.permission_status !== undefined) newRow[colMap.permission_status] = String(payload.permission_status || 'OWNED');
    if (colMap.credit !== undefined) newRow[colMap.credit] = String(payload.credit || 'InsideTheIOM');
    if (colMap.file_size !== undefined) newRow[colMap.file_size] = String(payload.file_size || '');
    if (colMap.mime_type !== undefined) newRow[colMap.mime_type] = String(payload.mime_type || 'image/png');
    if (colMap.created_at !== undefined) newRow[colMap.created_at] = now;
    if (colMap.updated_at !== undefined) newRow[colMap.updated_at] = now;
    sheet.appendRow(newRow);
  } else {
    if (colMap.article_id !== undefined && payload.article_id !== undefined) sheet.getRange(rowIdx, colMap.article_id + 1).setValue(String(payload.article_id));
    if (colMap.file_name !== undefined && payload.file_name !== undefined) sheet.getRange(rowIdx, colMap.file_name + 1).setValue(String(payload.file_name));
    if (colMap.storage_path !== undefined && storagePath) sheet.getRange(rowIdx, colMap.storage_path + 1).setValue(storagePath);
    if (colMap.image_url !== undefined && payload.image_url !== undefined) sheet.getRange(rowIdx, colMap.image_url + 1).setValue(String(payload.image_url));
    if (colMap.headline !== undefined && payload.headline !== undefined) sheet.getRange(rowIdx, colMap.headline + 1).setValue(String(payload.headline).slice(0, 240));
    if (colMap.dimensions !== undefined && payload.dimensions !== undefined) sheet.getRange(rowIdx, colMap.dimensions + 1).setValue(String(payload.dimensions));
    if (colMap.storage_provider !== undefined && payload.storage_provider !== undefined) sheet.getRange(rowIdx, colMap.storage_provider + 1).setValue(String(payload.storage_provider));
    if (colMap.upload_status !== undefined) sheet.getRange(rowIdx, colMap.upload_status + 1).setValue(String(payload.upload_status || 'UPLOADED'));
    if (colMap.file_size !== undefined && payload.file_size !== undefined) sheet.getRange(rowIdx, colMap.file_size + 1).setValue(String(payload.file_size));
    if (colMap.mime_type !== undefined && payload.mime_type !== undefined) sheet.getRange(rowIdx, colMap.mime_type + 1).setValue(String(payload.mime_type));
    if (colMap.updated_at !== undefined) sheet.getRange(rowIdx, colMap.updated_at + 1).setValue(now);
  }

  log_('INFO', 'MEDIA', 'Saved MEDIA record ' + mediaId, storagePath || String(payload.image_url || ''));
  return studioPostJson_({
    ok: true,
    media_id: mediaId,
    storage_path: storagePath
  });
}

function handleDeleteMediaRecord_(payload) {
  var sheet = getSheet_('MEDIA');
  var colMap = ensureColumns_(sheet, ['media_id', 'storage_path', 'upload_status', 'updated_at']);
  var mediaId = String(payload.media_id || '').trim();
  var storagePath = String(payload.storage_path || '').trim();

  var rowIdx = -1;
  if (mediaId && colMap.media_id !== undefined) {
    rowIdx = findRowIndexByValue_(sheet, colMap.media_id, mediaId);
  }
  if (rowIdx === -1 && storagePath && colMap.storage_path !== undefined) {
    rowIdx = findRowIndexByValue_(sheet, colMap.storage_path, storagePath);
  }

  if (rowIdx === -1) {
    return studioPostJson_({ ok: true, deleted: false, message: 'No matching MEDIA row found.' });
  }

  // Delete row cleanly so Media Library stays in sync
  sheet.deleteRow(rowIdx);
  log_('INFO', 'MEDIA', 'Deleted MEDIA record', mediaId || storagePath);
  return studioPostJson_({ ok: true, deleted: true });
}

function handleSaveDiscoveredNews_(payload) {
  var items = Array.isArray(payload.items) ? payload.items : [];
  if (items.length === 0) {
    return studioPostJson_({ ok: true, saved_count: 0, skipped_count: 0, items: [] });
  }

  var sheet = getSheet_('NEWS');
  var colMap = ensureColumns_(sheet, [
    'article_id',
    'source_id',
    'source_name',
    'original_title',
    'description',
    'source_url',
    'image_url',
    'published_at',
    'discovered_at',
    'relevance_score',
    'status'
  ]);

  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  var existingUrls = {};
  var existingTitles = {};

  if (lastRow >= 2) {
    var existing = sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
    for (var r = 0; r < existing.length; r++) {
      var u = colMap.source_url !== undefined ? String(existing[r][colMap.source_url] || '').trim().toLowerCase() : '';
      var t = colMap.original_title !== undefined ? String(existing[r][colMap.original_title] || '').trim().toLowerCase().replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, ' ') : '';
      if (u) existingUrls[u] = true;
      if (t) existingTitles[t] = true;
    }
  }

  var savedItems = [];
  var skippedCount = 0;
  var nowIso = new Date().toISOString();

  for (var i = 0; i < items.length; i++) {
    var item = items[i] || {};
    var title = String(item.original_title || '').trim();
    var sourceUrl = String(item.source_url || '').trim();
    if (!title || !sourceUrl) {
      skippedCount++;
      continue;
    }

    var normUrl = sourceUrl.toLowerCase();
    var normTitle = title.toLowerCase().replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, ' ').trim();
    if (existingUrls[normUrl] || existingTitles[normTitle]) {
      skippedCount++;
      continue;
    }

    existingUrls[normUrl] = true;
    existingTitles[normTitle] = true;

    var articleId = String(item.article_id || '').trim() || ('ART_' + Date.now() + '_' + i);
    var newRow = new Array(lastCol).fill('');
    if (colMap.article_id !== undefined) newRow[colMap.article_id] = articleId;
    if (colMap.source_id !== undefined) newRow[colMap.source_id] = String(item.source_id || 'RSS');
    if (colMap.source_name !== undefined) newRow[colMap.source_name] = String(item.source_name || 'Unknown');
    if (colMap.original_title !== undefined) newRow[colMap.original_title] = title.slice(0, 260);
    if (colMap.description !== undefined) newRow[colMap.description] = String(item.description || '').slice(0, 1500);
    if (colMap.source_url !== undefined) newRow[colMap.source_url] = sourceUrl;
    if (colMap.image_url !== undefined) newRow[colMap.image_url] = String(item.image_url || '');
    if (colMap.published_at !== undefined) newRow[colMap.published_at] = String(item.published_at || nowIso);
    if (colMap.discovered_at !== undefined) newRow[colMap.discovered_at] = String(item.discovered_at || nowIso);
    if (colMap.relevance_score !== undefined) newRow[colMap.relevance_score] = Number(item.relevance_score || 0);
    if (colMap.status !== undefined) newRow[colMap.status] = String(item.status || 'NEW');

    sheet.appendRow(newRow);
    savedItems.push({ article_id: articleId, original_title: title, source_url: sourceUrl });
  }

  log_('INFO', 'DISCOVERY', 'Saved ' + savedItems.length + ' new RSS story(ies) to NEWS', 'Skipped duplicates: ' + skippedCount);
  return studioPostJson_({
    ok: true,
    saved_count: savedItems.length,
    skipped_count: skippedCount,
    items: savedItems
  });
}

/* =====================================================
   2. UPDATE / UPSERT SOCIAL POST (PHASE 4)
===================================================== */

function handleUpdatePost_(payload) {
  var postId = String(payload.post_id || '').trim();
  if (!postId) {
    return studioPostJson_({ ok: false, error: 'post_id is required.' });
  }

  var sheet = getSheet_('SOCIAL_POSTS');
  var colMap = ensureColumns_(sheet, ['supporting_text', 'rejection_reason', 'updated_at']);
  var rowIdx = findRowIndexByValue_(sheet, colMap.post_id, postId);

  if (rowIdx === -1) {
    return studioPostJson_({ ok: false, error: 'Post not found: ' + postId });
  }

  if (payload.headline !== undefined) {
    sheet.getRange(rowIdx, colMap.headline + 1).setValue(String(payload.headline).slice(0, 200));
  }
  if (payload.caption !== undefined) {
    sheet.getRange(rowIdx, colMap.caption + 1).setValue(String(payload.caption).slice(0, 2200));
  }
  if (payload.hashtags !== undefined) {
    sheet.getRange(rowIdx, colMap.hashtags + 1).setValue(String(payload.hashtags).slice(0, 500));
  }
  if (payload.supporting_text !== undefined) {
    sheet.getRange(rowIdx, colMap.supporting_text + 1).setValue(String(payload.supporting_text).slice(0, 1000));
  }
  if (payload.graphic_url !== undefined) {
    sheet.getRange(rowIdx, colMap.graphic_url + 1).setValue(String(payload.graphic_url).trim());
  }
  if (payload.status !== undefined) {
    var nextStatus = String(payload.status).trim().toUpperCase();
    if (!ALLOWED_POST_STATUSES[nextStatus]) {
      return studioPostJson_({ ok: false, error: 'Invalid status for update_post: ' + nextStatus });
    }
    sheet.getRange(rowIdx, colMap.status + 1).setValue(nextStatus);
  }

  sheet.getRange(rowIdx, colMap.updated_at + 1).setValue(new Date());
  log_('INFO', 'POST_EDITOR', 'Updated social post ' + postId);

  return studioPostJson_({
    ok: true,
    post_id: postId
  });
}

function handleUpsertPostForArticle_(payload) {
  var articleId = String(payload.article_id || '').trim();
  var platform = String(payload.platform || '').trim().toUpperCase();

  if (!articleId || (platform !== 'INSTAGRAM' && platform !== 'TIKTOK')) {
    return studioPostJson_({
      ok: false,
      error: 'Valid article_id and platform (INSTAGRAM or TIKTOK) are required.'
    });
  }

  var sheet = getSheet_('SOCIAL_POSTS');
  var colMap = ensureColumns_(sheet, ['supporting_text', 'rejection_reason', 'updated_at']);
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();

  var existingRowIdx = -1;
  var existingPostId = '';

  if (lastRow >= 2) {
    var data = sheet.getRange(1, 1, lastRow, lastCol).getValues();
    for (var r = 1; r < data.length; r++) {
      var rowArticleId = String(data[r][colMap.article_id] || '').trim();
      var rowPlatform = String(data[r][colMap.platform] || '').trim().toUpperCase();
      if (rowArticleId === articleId && rowPlatform === platform) {
        existingRowIdx = r + 1;
        existingPostId = String(data[r][colMap.post_id] || '').trim();
        break;
      }
    }
  }

  var headline = String(payload.headline || '').slice(0, 200);
  var caption = String(payload.caption || '').slice(0, 2200);
  var hashtags = String(payload.hashtags || '').slice(0, 500);
  var supportingText = String(payload.supporting_text || '').slice(0, 1000);
  var graphicUrl = String(payload.graphic_url || '').trim();
  var status = String(payload.status || 'DRAFT').trim().toUpperCase();
  if (!ALLOWED_POST_STATUSES[status]) {
    status = 'DRAFT';
  }

  var now = new Date();

  if (existingRowIdx !== -1) {
    sheet.getRange(existingRowIdx, colMap.headline + 1).setValue(headline);
    sheet.getRange(existingRowIdx, colMap.caption + 1).setValue(caption);
    sheet.getRange(existingRowIdx, colMap.hashtags + 1).setValue(hashtags);
    sheet.getRange(existingRowIdx, colMap.supporting_text + 1).setValue(supportingText);
    if (graphicUrl) {
      sheet.getRange(existingRowIdx, colMap.graphic_url + 1).setValue(graphicUrl);
    }
    sheet.getRange(existingRowIdx, colMap.status + 1).setValue(status);
    sheet.getRange(existingRowIdx, colMap.updated_at + 1).setValue(now);

    log_('INFO', 'POST_EDITOR', 'Updated ' + platform + ' draft for article ' + articleId);
    return studioPostJson_({ ok: true, post_id: existingPostId });
  }

  var newPostId = Utilities.getUuid();
  var newRow = new Array(Object.keys(colMap).length).fill('');
  newRow[colMap.post_id] = newPostId;
  newRow[colMap.article_id] = articleId;
  newRow[colMap.platform] = platform;
  newRow[colMap.caption] = caption;
  newRow[colMap.headline] = headline;
  newRow[colMap.hashtags] = hashtags;
  newRow[colMap.graphic_url] = graphicUrl;
  newRow[colMap.status] = status;
  newRow[colMap.created_at] = now;
  newRow[colMap.supporting_text] = supportingText;
  newRow[colMap.rejection_reason] = '';
  newRow[colMap.updated_at] = now;

  sheet.appendRow(newRow);
  log_('INFO', 'POST_EDITOR', 'Created ' + platform + ' draft for article ' + articleId);

  return studioPostJson_({ ok: true, post_id: newPostId });
}

/* =====================================================
   3. APPROVAL WORKFLOW (PHASE 4)
===================================================== */

function handleSetPostStatus_(payload) {
  var postId = String(payload.post_id || '').trim();
  var nextStatus = String(payload.status || '').trim().toUpperCase();
  var rejectionReason = String(payload.rejection_reason || '').trim().slice(0, 500);

  if (!postId || !ALLOWED_POST_STATUSES[nextStatus]) {
    return studioPostJson_({
      ok: false,
      error: 'Valid post_id and status (DRAFT, NEEDS_REVIEW, APPROVED, REJECTED) are required.'
    });
  }

  if (nextStatus === 'REJECTED' && !rejectionReason) {
    return studioPostJson_({
      ok: false,
      error: 'A rejection_reason is required when rejecting a post.'
    });
  }

  var sheet = getSheet_('SOCIAL_POSTS');
  var colMap = ensureColumns_(sheet, ['supporting_text', 'rejection_reason', 'updated_at']);
  var rowIdx = findRowIndexByValue_(sheet, colMap.post_id, postId);

  if (rowIdx === -1) {
    return studioPostJson_({ ok: false, error: 'Post not found: ' + postId });
  }

  sheet.getRange(rowIdx, colMap.status + 1).setValue(nextStatus);
  sheet.getRange(rowIdx, colMap.rejection_reason + 1).setValue(
    nextStatus === 'REJECTED' ? rejectionReason : ''
  );
  sheet.getRange(rowIdx, colMap.updated_at + 1).setValue(new Date());

  log_(
    'INFO',
    'APPROVAL',
    'Post ' + postId + ' marked ' + nextStatus,
    nextStatus === 'REJECTED' ? rejectionReason : ''
  );

  return studioPostJson_({
    ok: true,
    post_id: postId,
    status: nextStatus
  });
}

/* =====================================================
   4. PUBLISHING QUEUE (PHASE 4 — NO LIVE PUBLISHING)
===================================================== */

function handleEnqueuePost_(payload) {
  var postId = String(payload.post_id || '').trim();
  var scheduledAt = String(payload.scheduled_at || '').trim();

  if (!postId || !scheduledAt) {
    return studioPostJson_({
      ok: false,
      error: 'post_id and scheduled_at are required.'
    });
  }

  var postsSheet = getSheet_('SOCIAL_POSTS');
  var postsCols = ensureColumns_(postsSheet, ['supporting_text', 'rejection_reason', 'updated_at']);
  var postRowIdx = findRowIndexByValue_(postsSheet, postsCols.post_id, postId);

  if (postRowIdx === -1) {
    return studioPostJson_({ ok: false, error: 'Post not found: ' + postId });
  }

  var currentStatus = String(
    postsSheet.getRange(postRowIdx, postsCols.status + 1).getValue() || ''
  ).trim().toUpperCase();

  if (currentStatus !== 'APPROVED') {
    return studioPostJson_({
      ok: false,
      error: 'Only APPROVED posts can be added to the publishing queue. Current status: ' + currentStatus
    });
  }

  var platform = String(
    postsSheet.getRange(postRowIdx, postsCols.platform + 1).getValue() || 'INSTAGRAM'
  ).trim().toUpperCase();

  var queueSheet = getSheet_('QUEUE');
  var queueCols = getColumnMap_(queueSheet);
  var existingQueueRowIdx = findRowIndexByValue_(queueSheet, queueCols.post_id, postId);
  var queueId = '';

  if (existingQueueRowIdx !== -1) {
    queueId = String(queueSheet.getRange(existingQueueRowIdx, queueCols.queue_id + 1).getValue());
    queueSheet.getRange(existingQueueRowIdx, queueCols.scheduled_at + 1).setValue(scheduledAt);
    queueSheet.getRange(existingQueueRowIdx, queueCols.status + 1).setValue('SCHEDULED');
  } else {
    queueId = Utilities.getUuid();
    queueSheet.appendRow([
      queueId,
      postId,
      platform,
      scheduledAt,
      'SCHEDULED',
      '',
      '',
      ''
    ]);
  }

  postsSheet.getRange(postRowIdx, postsCols.status + 1).setValue('SCHEDULED');
  postsSheet.getRange(postRowIdx, postsCols.updated_at + 1).setValue(new Date());

  log_('INFO', 'QUEUE', 'Queued post ' + postId + ' for ' + scheduledAt);

  return studioPostJson_({
    ok: true,
    queue_id: queueId,
    post_id: postId,
    status: 'SCHEDULED',
    scheduled_at: scheduledAt
  });
}

function handleUpdateQueueSchedule_(payload) {
  var queueId = String(payload.queue_id || '').trim();
  var scheduledAt = String(payload.scheduled_at || '').trim();

  if (!queueId || !scheduledAt) {
    return studioPostJson_({
      ok: false,
      error: 'queue_id and scheduled_at are required.'
    });
  }

  var queueSheet = getSheet_('QUEUE');
  var queueCols = getColumnMap_(queueSheet);
  var rowIdx = findRowIndexByValue_(queueSheet, queueCols.queue_id, queueId);

  if (rowIdx === -1) {
    return studioPostJson_({ ok: false, error: 'Queue item not found: ' + queueId });
  }

  queueSheet.getRange(rowIdx, queueCols.scheduled_at + 1).setValue(scheduledAt);
  log_('INFO', 'QUEUE', 'Rescheduled queue item ' + queueId + ' to ' + scheduledAt);

  return studioPostJson_({
    ok: true,
    queue_id: queueId,
    scheduled_at: scheduledAt
  });
}

function handleRecordPublishResult_(payload) {
  var postId = String(payload.post_id || '').trim();
  var queueId = String(payload.queue_id || '').trim();
  var jobId = String(payload.job_id || '').trim();
  var resultStatus = String(payload.status || '').trim().toUpperCase();
  var platformPostId = String(payload.platform_post_id || '').trim();
  var bufferPostId = String(payload.buffer_post_id || platformPostId || '').trim();
  var publishedAt = String(payload.published_at || '').trim();
  var scheduledAt = String(payload.scheduled_at || '').trim();
  var errorMessage = String(payload.error_message || '').trim().slice(0, 500);

  var allowedStatuses = ['PUBLISHED', 'FAILED', 'SCHEDULED', 'NOTIFICATION_REQUIRED', 'DRAFT', 'CANCELLED'];
  if ((!postId && !queueId) || allowedStatuses.indexOf(resultStatus) === -1) {
    return studioPostJson_({
      ok: false,
      error: 'Valid post_id or queue_id and status (PUBLISHED, SCHEDULED, NOTIFICATION_REQUIRED, DRAFT, CANCELLED, FAILED) are required.'
    });
  }

  var queueSheet = getSheet_('QUEUE');
  var queueCols = ensureColumns_(queueSheet, ['job_id', 'buffer_post_id']);
  var queueRowIdx = queueId
    ? findRowIndexByValue_(queueSheet, queueCols.queue_id, queueId)
    : findRowIndexByValue_(queueSheet, queueCols.post_id, postId);

  if (queueRowIdx !== -1) {
    queueSheet.getRange(queueRowIdx, queueCols.status + 1).setValue(resultStatus);
    if (jobId) {
      queueSheet.getRange(queueRowIdx, queueCols.job_id + 1).setValue(jobId);
    }
    if (bufferPostId) {
      queueSheet.getRange(queueRowIdx, queueCols.platform_post_id + 1).setValue(platformPostId || bufferPostId);
      queueSheet.getRange(queueRowIdx, queueCols.buffer_post_id + 1).setValue(bufferPostId);
    }
    if (scheduledAt && queueCols.scheduled_at !== undefined) {
      queueSheet.getRange(queueRowIdx, queueCols.scheduled_at + 1).setValue(scheduledAt);
    }
    if (resultStatus === 'PUBLISHED') {
      queueSheet.getRange(queueRowIdx, queueCols.published_at + 1).setValue(publishedAt || new Date());
      queueSheet.getRange(queueRowIdx, queueCols.error_message + 1).setValue('');
    } else if (resultStatus === 'CANCELLED') {
      queueSheet.getRange(queueRowIdx, queueCols.platform_post_id + 1).setValue('');
      queueSheet.getRange(queueRowIdx, queueCols.buffer_post_id + 1).setValue('');
      queueSheet.getRange(queueRowIdx, queueCols.error_message + 1).setValue(errorMessage);
    } else {
      queueSheet.getRange(queueRowIdx, queueCols.error_message + 1).setValue(errorMessage);
    }
  }

  if (resultStatus === 'PUBLISHED' && postId) {
    var postsSheet = getSheet_('SOCIAL_POSTS');
    var postsCols = ensureColumns_(postsSheet, ['supporting_text', 'rejection_reason', 'updated_at']);
    var postRowIdx = findRowIndexByValue_(postsSheet, postsCols.post_id, postId);
    if (postRowIdx !== -1) {
      postsSheet.getRange(postRowIdx, postsCols.status + 1).setValue('PUBLISHED');
      postsSheet.getRange(postRowIdx, postsCols.updated_at + 1).setValue(new Date());
    }
  } else if (resultStatus === 'SCHEDULED' && postId) {
    var postsSheetSched = getSheet_('SOCIAL_POSTS');
    var postsColsSched = ensureColumns_(postsSheetSched, ['supporting_text', 'rejection_reason', 'updated_at']);
    var postRowIdxSched = findRowIndexByValue_(postsSheetSched, postsColsSched.post_id, postId);
    if (postRowIdxSched !== -1) {
      postsSheetSched.getRange(postRowIdxSched, postsColsSched.status + 1).setValue('SCHEDULED');
      postsSheetSched.getRange(postRowIdxSched, postsColsSched.updated_at + 1).setValue(new Date());
    }
  }

  log_(
    resultStatus === 'FAILED' ? 'ERROR' : 'INFO',
    'PUBLISH',
    'Job ' + jobId + ' for post ' + (postId || queueId) + ' -> ' + resultStatus,
    bufferPostId || errorMessage
  );

  return studioPostJson_({
    ok: true,
    post_id: postId,
    queue_id: queueId,
    job_id: jobId,
    buffer_post_id: bufferPostId,
    status: resultStatus
  });
}

/* =====================================================
   5. HELPERS
===================================================== */

function getColumnMap_(sheet) {
  var lastCol = sheet.getLastColumn();
  if (lastCol < 1) return {};
  var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  var map = {};
  headers.forEach(function(h, idx) {
    var key = String(h || '').trim();
    if (key) map[key] = idx;
  });
  return map;
}

function ensureColumns_(sheet, requiredHeaders) {
  var map = getColumnMap_(sheet);
  var nextCol = sheet.getLastColumn() + 1;
  requiredHeaders.forEach(function(header) {
    if (map[header] === undefined) {
      sheet.getRange(1, nextCol).setValue(header);
      map[header] = nextCol - 1;
      nextCol++;
    }
  });
  return map;
}

function findRowIndexByValue_(sheet, colIndex, targetValue) {
  if (colIndex === undefined) return -1;
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return -1;
  var values = sheet.getRange(2, colIndex + 1, lastRow - 1, 1).getValues();
  for (var i = 0; i < values.length; i++) {
    if (String(values[i][0] || '').trim() === targetValue) {
      return i + 2;
    }
  }
  return -1;
}

function getOrCreateStudioGraphicsFolder_() {
  var configuredId = PropertiesService
    .getScriptProperties()
    .getProperty('STUDIO_DRIVE_FOLDER_ID');

  if (configuredId) {
    return DriveApp.getFolderById(configuredId);
  }

  var folderName = 'InsideTheIOM Studio Graphics';
  var folders = DriveApp.getFoldersByName(folderName);
  if (folders.hasNext()) {
    return folders.next();
  }
  return DriveApp.createFolder(folderName);
}

function authorizeStudioDrive() {
  getOrCreateStudioGraphicsFolder_();
}

function studioPostJson_(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

/* =====================================================
   6. ANALYTICS SNAPSHOTS (PHASE 7)
===================================================== */

function handleSaveAnalyticsSnapshots_(payload) {
  var rows = Array.isArray(payload.snapshots) ? payload.snapshots : [];
  if (rows.length === 0) {
    return studioPostJson_({ ok: true, saved: 0 });
  }

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName('ANALYTICS_SNAPSHOTS');
  var headers = [
    'snapshot_id',
    'captured_at',
    'date_key',
    'platform',
    'channel_id',
    'buffer_post_id',
    'post_id',
    'category',
    'headline',
    'published_at',
    'views',
    'reach',
    'likes',
    'comments',
    'shares',
    'saves',
    'engagement_rate',
    'external_link',
    'source'
  ];

  if (!sheet) {
    sheet = ss.insertSheet('ANALYTICS_SNAPSHOTS');
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  }

  var colMap = ensureColumns_(sheet, headers);
  var existingById = {};
  var lastRow = sheet.getLastRow();
  if (lastRow >= 2 && colMap.snapshot_id !== undefined) {
    var existingVals = sheet.getRange(2, colMap.snapshot_id + 1, lastRow - 1, 1).getValues();
    for (var i = 0; i < existingVals.length; i++) {
      var sid = String(existingVals[i][0] || '').trim();
      if (sid) existingById[sid] = i + 2;
    }
  }

  var saved = 0;
  var colCount = Object.keys(colMap).length;

  rows.forEach(function(item) {
    var sid = String(item.snapshot_id || '').trim();
    if (!sid) return;
    var rowData = new Array(colCount).fill('');
    headers.forEach(function(h) {
      rowData[colMap[h]] = item[h] !== undefined && item[h] !== null ? item[h] : '';
    });

    if (existingById[sid]) {
      sheet.getRange(existingById[sid], 1, 1, colCount).setValues([rowData]);
    } else {
      sheet.appendRow(rowData);
    }
    saved++;
  });

  return studioPostJson_({ ok: true, saved: saved });
}

/* =====================================================
   7. PHASE 9 — PERSISTENT AUTOMATION & CONTENT INSIGHTS
===================================================== */

function getOrCreateSheetWithHeaders_(sheetName, headers) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  }
  var colMap = ensureColumns_(sheet, headers);
  return { sheet: sheet, colMap: colMap };
}

function upsertRowById_(sheet, colMap, idHeader, idValue, headers, record) {
  var colCount = Object.keys(colMap).length;
  var rowData = new Array(colCount).fill('');
  headers.forEach(function(h) {
    rowData[colMap[h]] = record[h] !== undefined && record[h] !== null ? record[h] : '';
  });
  var existingRowIdx = findRowIndexByValue_(sheet, colMap[idHeader], idValue);
  if (existingRowIdx !== -1) {
    sheet.getRange(existingRowIdx, 1, 1, colCount).setValues([rowData]);
  } else {
    sheet.appendRow(rowData);
  }
}

function handleSaveAutomationSettings_(payload) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var rows = Array.isArray(payload.rows) ? payload.rows : [];
    var headers = [
      'automation_id',
      'enabled',
      'config_json',
      'schedule_json',
      'last_successful_execution',
      'next_scheduled_execution',
      'updated_at'
    ];
    var ctx = getOrCreateSheetWithHeaders_('AUTOMATION_SETTINGS', headers);
    rows.forEach(function(r) {
      var id = String(r.automation_id || '').trim();
      if (!id) return;
      upsertRowById_(ctx.sheet, ctx.colMap, 'automation_id', id, headers, r);
    });
    return studioPostJson_({ ok: true, saved: rows.length });
  } finally {
    lock.releaseLock();
  }
}

function handleAppendAutomationLog_(payload) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var log = payload.log || {};
    var logId = String(log.log_id || '').trim();
    if (!logId) {
      return studioPostJson_({ ok: false, error: 'log.log_id is required.' });
    }
    var headers = [
      'log_id',
      'automation_name',
      'execution_id',
      'start_time',
      'completion_time',
      'status',
      'stories_discovered',
      'drafts_generated',
      'images_selected',
      'graphics_generated',
      'posts_scheduled',
      'error_details'
    ];
    var ctx = getOrCreateSheetWithHeaders_('AUTOMATION_LOGS', headers);
    upsertRowById_(ctx.sheet, ctx.colMap, 'log_id', logId, headers, log);
    return studioPostJson_({ ok: true, log_id: logId });
  } finally {
    lock.releaseLock();
  }
}

function handleUpsertAutomationJob_(payload) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var job = payload.job || {};
    var jobId = String(job.job_id || '').trim();
    if (!jobId) {
      return studioPostJson_({ ok: false, error: 'job.job_id is required.' });
    }
    var headers = [
      'job_id',
      'job_type',
      'related_id',
      'job_status',
      'execution_attempt',
      'created_at',
      'updated_at',
      'last_error'
    ];
    var ctx = getOrCreateSheetWithHeaders_('AUTOMATION_JOBS', headers);
    upsertRowById_(ctx.sheet, ctx.colMap, 'job_id', jobId, headers, job);
    return studioPostJson_({ ok: true, job_id: jobId });
  } finally {
    lock.releaseLock();
  }
}

function handleAcquireAutomationLock_(payload) {
  var lockKey = String(payload.lock_key || '').trim();
  var ownerId = String(payload.owner_id || '').trim();
  var ttlMs = Number(payload.ttl_ms || 600000);
  if (!lockKey || !ownerId) {
    return studioPostJson_({ ok: false, error: 'lock_key and owner_id are required.' });
  }

  var scriptLock = LockService.getScriptLock();
  scriptLock.waitLock(15000);
  try {
    var headers = [
      'job_id',
      'job_type',
      'related_id',
      'job_status',
      'execution_attempt',
      'created_at',
      'updated_at',
      'last_error'
    ];
    var ctx = getOrCreateSheetWithHeaders_('AUTOMATION_JOBS', headers);
    var rowIdx = findRowIndexByValue_(ctx.sheet, ctx.colMap.job_id, lockKey);
    var nowMs = Date.now();
    var nowIso = new Date(nowMs).toISOString();

    if (rowIdx !== -1) {
      var curStatus = String(ctx.sheet.getRange(rowIdx, ctx.colMap.job_status + 1).getValue() || '');
      var updatedAtRaw = String(ctx.sheet.getRange(rowIdx, ctx.colMap.updated_at + 1).getValue() || '');
      var updatedMs = updatedAtRaw ? Date.parse(updatedAtRaw) : 0;
      if (curStatus === 'LOCKED' && updatedMs && (nowMs - updatedMs) < ttlMs) {
        return studioPostJson_({ ok: true, acquired: false, reason: 'Lock held by another execution.' });
      }
    }

    upsertRowById_(ctx.sheet, ctx.colMap, 'job_id', lockKey, headers, {
      job_id: lockKey,
      job_type: 'LOCK',
      related_id: ownerId,
      job_status: 'LOCKED',
      execution_attempt: 1,
      created_at: nowIso,
      updated_at: nowIso,
      last_error: ''
    });
    return studioPostJson_({ ok: true, acquired: true });
  } finally {
    scriptLock.releaseLock();
  }
}

function handleReleaseAutomationLock_(payload) {
  var lockKey = String(payload.lock_key || '').trim();
  if (!lockKey) {
    return studioPostJson_({ ok: false, error: 'lock_key is required.' });
  }
  var scriptLock = LockService.getScriptLock();
  scriptLock.waitLock(15000);
  try {
    var headers = [
      'job_id',
      'job_type',
      'related_id',
      'job_status',
      'execution_attempt',
      'created_at',
      'updated_at',
      'last_error'
    ];
    var ctx = getOrCreateSheetWithHeaders_('AUTOMATION_JOBS', headers);
    upsertRowById_(ctx.sheet, ctx.colMap, 'job_id', lockKey, headers, {
      job_id: lockKey,
      job_type: 'LOCK',
      related_id: '',
      job_status: 'RELEASED',
      execution_attempt: 1,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      last_error: ''
    });
    return studioPostJson_({ ok: true, released: true });
  } finally {
    scriptLock.releaseLock();
  }
}

function handleSaveContentInsight_(payload) {
  var scriptLock = LockService.getScriptLock();
  scriptLock.waitLock(15000);
  try {
    var insight = payload.insight || {};
    var insightId = String(insight.insight_id || '').trim();
    if (!insightId) {
      return studioPostJson_({ ok: false, error: 'insight.insight_id is required.' });
    }
    var headers = [
      'insight_id',
      'insight_type',
      'status',
      'title',
      'created_at',
      'updated_at',
      'date_range',
      'posts_analysed',
      'confidence',
      'payload_json'
    ];
    var ctx = getOrCreateSheetWithHeaders_('CONTENT_INSIGHTS', headers);
    upsertRowById_(ctx.sheet, ctx.colMap, 'insight_id', insightId, headers, insight);
    return studioPostJson_({ ok: true, insight_id: insightId });
  } finally {
    scriptLock.releaseLock();
  }
}

/* =====================================================
   8. PHASE 10 — NEWSROOM INTELLIGENCE STORAGE
===================================================== */

function handleSaveNewsroomIntelligence_(payload) {
  var scriptLock = LockService.getScriptLock();
  scriptLock.waitLock(15000);
  try {
    var nowIso = new Date().toISOString();

    var groups = Array.isArray(payload.groups) ? payload.groups : [];
    if (groups.length > 0) {
      var gHeaders = ['group_id', 'main_headline', 'category', 'development_status', 'publisher_count', 'publishers_json', 'story_ids_json', 'latest_update_at'];
      var gCtx = getOrCreateSheetWithHeaders_('STORY_GROUPS', gHeaders);
      var dHeaders = ['development_id', 'group_id', 'source', 'headline', 'change_note', 'recorded_at'];
      var dCtx = getOrCreateSheetWithHeaders_('STORY_DEVELOPMENTS', dHeaders);

      groups.forEach(function(g) {
        if (!g.groupId) return;
        upsertRowById_(gCtx.sheet, gCtx.colMap, 'group_id', g.groupId, gHeaders, {
          group_id: g.groupId,
          main_headline: g.mainHeadline || '',
          category: g.category || '',
          development_status: g.developmentStatus || 'NEW',
          publisher_count: g.publisherCount || 1,
          publishers_json: JSON.stringify(g.publishers || []),
          story_ids_json: JSON.stringify(g.storyIds || []),
          latest_update_at: g.latestUpdateAt || nowIso
        });
        if (Array.isArray(g.timeline)) {
          g.timeline.forEach(function(t, idx) {
            var devId = g.groupId + '_' + idx;
            upsertRowById_(dCtx.sheet, dCtx.colMap, 'development_id', devId, dHeaders, {
              development_id: devId,
              group_id: g.groupId,
              source: t.source || '',
              headline: t.headline || '',
              change_note: t.changeNote || '',
              recorded_at: t.date || nowIso
            });
          });
        }
      });
    }

    var trends = Array.isArray(payload.trends) ? payload.trends : [];
    if (trends.length > 0) {
      var tHeaders = ['trend_id', 'topic', 'area', 'why_gaining_attention', 'article_count', 'publisher_count', 'confidence', 'date_range', 'updated_at'];
      var tCtx = getOrCreateSheetWithHeaders_('TREND_INSIGHTS', tHeaders);
      trends.forEach(function(t) {
        if (!t.id) return;
        upsertRowById_(tCtx.sheet, tCtx.colMap, 'trend_id', t.id, tHeaders, {
          trend_id: t.id,
          topic: t.topic || '',
          area: t.area || '',
          why_gaining_attention: t.whyGainingAttention || '',
          article_count: t.articleCount || 0,
          publisher_count: t.publisherCount || 0,
          confidence: t.confidence || 'low',
          date_range: t.dateRange || '',
          updated_at: nowIso
        });
      });
    }

    var events = Array.isArray(payload.events) ? payload.events : [];
    if (events.length > 0) {
      var eHeaders = ['event_id', 'name', 'date_time', 'location', 'source', 'source_url', 'confirmed', 'last_verified_at'];
      var eCtx = getOrCreateSheetWithHeaders_('EVENTS', eHeaders);
      events.forEach(function(ev) {
        if (!ev.id) return;
        upsertRowById_(eCtx.sheet, eCtx.colMap, 'event_id', ev.id, eHeaders, {
          event_id: ev.id,
          name: ev.name || '',
          date_time: ev.dateTime || '',
          location: ev.location || '',
          source: ev.source || '',
          source_url: ev.sourceUrl || '',
          confirmed: Boolean(ev.confirmed),
          last_verified_at: ev.lastVerifiedAt || nowIso
        });
      });
    }

    var sources = Array.isArray(payload.sources) ? payload.sources : [];
    if (sources.length > 0) {
      var sHeaders = ['source_id', 'name', 'feed_url', 'enabled', 'last_successful_check', 'articles_discovered_count', 'error_status'];
      var sCtx = getOrCreateSheetWithHeaders_('SOURCE_MONITORING', sHeaders);
      sources.forEach(function(s) {
        if (!s.id) return;
        upsertRowById_(sCtx.sheet, sCtx.colMap, 'source_id', s.id, sHeaders, {
          source_id: s.id,
          name: s.name || '',
          feed_url: s.feedUrl || '',
          enabled: Boolean(s.enabled),
          last_successful_check: s.lastSuccessfulCheck || '',
          articles_discovered_count: s.articlesDiscoveredCount || 0,
          error_status: s.errorStatus || ''
        });
      });
    }

    var opportunities = Array.isArray(payload.opportunities) ? payload.opportunities : [];
    if (opportunities.length > 0) {
      var oHeaders = ['opportunity_id', 'angle', 'why_it_matters', 'priority', 'supporting_evidence', 'updated_at'];
      var oCtx = getOrCreateSheetWithHeaders_('STORY_OPPORTUNITIES', oHeaders);
      opportunities.forEach(function(o) {
        if (!o.id) return;
        upsertRowById_(oCtx.sheet, oCtx.colMap, 'opportunity_id', o.id, oHeaders, {
          opportunity_id: o.id,
          angle: o.angle || '',
          why_it_matters: o.whyItMatters || '',
          priority: o.priority || 'medium',
          supporting_evidence: o.supportingEvidence || '',
          updated_at: nowIso
        });
      });
    }

    return studioPostJson_({ ok: true });
  } finally {
    scriptLock.releaseLock();
  }
}

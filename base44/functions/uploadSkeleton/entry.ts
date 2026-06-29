import { createClientFromRequest } from 'npm:@base44/sdk@0.8.31';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const { video_id, skeleton_data } = await req.json();
    if (!video_id || !skeleton_data) {
      return Response.json({ error: 'Missing required fields' }, { status: 400 });
    }

    // Create a File from the skeleton JSON string and upload via backend integration
    const blob = new Blob([skeleton_data], { type: 'application/json' });
    const file = new File([blob], `${video_id}_skeleton.json`, { type: 'application/json' });

    const uploadResult = await base44.asServiceRole.integrations.Core.UploadFile({ file });
    const fileUrl = uploadResult?.file_url;

    if (!fileUrl) {
      return Response.json({ error: 'Upload failed — no file_url returned' }, { status: 500 });
    }

    // Update the UserVideo with the file URL
    await base44.entities.UserVideo.update(video_id, {
      skeleton_data: fileUrl,
      status: 'ready',
    });

    return Response.json({ success: true, file_url: fileUrl });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});
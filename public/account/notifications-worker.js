// Only handle clicks on notifications shown by an open site page.
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const page=event.notification.data==='messages'?'messages':'notifications';
  event.waitUntil(self.clients.openWindow('/forums/#'+page));
});

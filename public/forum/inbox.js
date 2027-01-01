async function render(root,view,params,current,quotes){
  if(view==='notifications'){
    const {renderNotifications}=await import('./notifications.js?v=20270101-notifications');
    if(current())await renderNotifications(root,params,current);
    return;
  }
  const {renderMessenger}=await import('./messenger.js?v=20261231-shared-editor');
  if(current())await renderMessenger(root,params,current,quotes);
}

window.DragonInbox={render};

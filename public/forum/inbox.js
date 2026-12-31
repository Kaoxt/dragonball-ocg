async function render(root,view,params,current,quotes){
  if(view==='notifications'){
    const {renderNotifications}=await import('./notifications.js?v=20261231-admin-reports');
    if(current())await renderNotifications(root,params,current);
    return;
  }
  const {renderMessenger}=await import('./messenger.js?v=20261231-message-menus');
  if(current())await renderMessenger(root,params,current,quotes);
}

window.DragonInbox={render};

use clap::Subcommand;
use colored::Colorize;

use crate::client::GrpcClient;
use crate::table::DockerTable;

#[derive(Subcommand, Clone)]
pub enum SessionCommand {
    /// Create a new session
    Create {
        /// Session name
        name: String,
    },

    /// List all sessions
    Ls,

    /// Get session info
    Get {
        /// Session ID
        id: i32,
    },

    /// Delete a session
    Delete {
        /// Session ID
        id: i32,
    },

    /// Rename a session
    Rename {
        /// Session ID
        id: i32,

        /// New name
        name: String,
    },

    /// Clone a session with all its contents
    Clone {
        /// Session name to clone
        name: String,
    },

    /// Lock a session (only owner can modify)
    Lock {
        /// Session ID
        id: i32,
    },

    /// Unlock a session
    Unlock {
        /// Session ID
        id: i32,
    },

    /// Manage session users
    User {
        #[command(subcommand)]
        command: SessionUserCommand,
    },
}

#[derive(Subcommand, Clone)]
pub enum SessionUserCommand {
    /// Add a user to a session
    Add {
        /// Session ID
        #[arg(long, short = 's')]
        session: i32,

        /// User ID
        #[arg(long, short = 'u')]
        user: String,

        /// Role (owner, editor, viewer)
        #[arg(long, short = 'r', default_value = "editor")]
        role: String,
    },

    /// Remove a user from a session
    Remove {
        /// Session ID
        #[arg(long, short = 's')]
        session: i32,

        /// User ID
        #[arg(long, short = 'u')]
        user: String,
    },

    /// List users in a session
    Ls {
        /// Session ID
        #[arg(long, short = 's')]
        session: i32,
    },
}

pub async fn run(cmd: SessionCommand, client: &mut GrpcClient, json: bool) -> anyhow::Result<()> {
    match cmd {
        SessionCommand::Create { name } => {
            let resp = client.create_session(&name).await?;
            if json {
                println!("{}", serde_json::to_string(&session_to_json(&resp.session))?);
                return Ok(());
            }
            let s = &resp.session;
            println!("{} Created session: {} (id: {})", "✓".green().bold(), s.name.cyan(), s.id.to_string().dimmed());
        }

        SessionCommand::Ls => {
            let resp = client.list_sessions().await?;
            if json {
                let items: Vec<_> = resp.sessions.iter().map(|s| session_to_json(s)).collect();
                println!("{}", serde_json::to_string(&items)?);
                return Ok(());
            }
            if resp.sessions.is_empty() {
                println!("{}", "No sessions found.".dimmed());
            } else {
                let mut table = DockerTable::new(vec!["ID", "Name", "Locked"]);
                for s in &resp.sessions {
                    table.add_row(vec![
                        s.id.to_string(),
                        s.name.clone(),
                        if s.locked { "Yes".to_string() } else { "No".to_string() },
                    ]);
                }
                table.print();
            }
        }

        SessionCommand::Get { id } => {
            let resp = client.get_session(id).await?;
            if json {
                println!("{}", serde_json::to_string(&session_to_json(&resp.session))?);
                return Ok(());
            }
            let s = &resp.session;
            println!("{}:         {}", "ID".bold(), s.id);
            println!("{}:       {}", "Name".bold(), s.name);
            println!("{}:      {}", "Owner".bold(), s.owner_user_id);
            println!("{}:     {}", "Locked".bold(), if s.locked { "Yes" } else { "No" });
            if let Some(ws_id) = s.focused_workspace_id {
                println!("{}:  {}", "Workspace".bold(), ws_id);
            }
            if let Some(tab_id) = s.focused_tab_id {
                println!("{}:        {}", "Tab".bold(), tab_id);
            }
            if let Some(pane_id) = s.focused_pane_id {
                println!("{}:       {}", "Pane".bold(), pane_id);
            }
            println!("{}:    {}", "Created".bold(), s.created_at);
            println!("{}: {}", "Last Active".bold(), s.last_active_at);
        }

        SessionCommand::Delete { id } => {
            let resp = client.delete_session(id).await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({"ok": resp.ok}))?);
                return Ok(());
            }
            println!("{} Deleted session {}", "✓".green().bold(), id);
        }

        SessionCommand::Rename { id, name } => {
            let resp = client.rename_session(id, &name).await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({"ok": resp.ok}))?);
                return Ok(());
            }
            println!("{} Renamed session {} to {}", "✓".green().bold(), id, name.cyan());
        }

        SessionCommand::Clone { name } => {
            let data_dir = super::get_data_dir(None);
            let db = crate::db::open_database(&data_dir.join("zem.db")).await?;
            let new_id = crate::commands::clone::clone_session(&db, &name).await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({"ok": true, "session_id": new_id}))?);
            } else {
                println!("{} Cloned session '{}' as session {}", "✓".green().bold(), name.cyan(), new_id.to_string().dimmed());
            }
        }

        SessionCommand::Lock { id } => {
            let resp = client.lock_session(id).await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({"ok": resp.ok}))?);
                return Ok(());
            }
            println!("{} Locked session {}", "✓".green().bold(), id);
        }

        SessionCommand::Unlock { id } => {
            let resp = client.unlock_session(id).await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({"ok": resp.ok}))?);
                return Ok(());
            }
            println!("{} Unlocked session {}", "✓".green().bold(), id);
        }

        SessionCommand::User { command } => {
            match command {
                SessionUserCommand::Add { session, user, role } => {
                    let resp = client.add_session_user(session, &user, &role).await?;
                    if json {
                        println!("{}", serde_json::to_string(&serde_json::json!({"ok": resp.ok}))?);
                        return Ok(());
                    }
                    println!("{} Added user {} to session {} as {}", "✓".green().bold(), user.cyan(), session, role);
                }

                SessionUserCommand::Remove { session, user } => {
                    let resp = client.remove_session_user(session, &user).await?;
                    if json {
                        println!("{}", serde_json::to_string(&serde_json::json!({"ok": resp.ok}))?);
                        return Ok(());
                    }
                    println!("{} Removed user {} from session {}", "✓".green().bold(), user.cyan(), session);
                }

                SessionUserCommand::Ls { session } => {
                    let resp = client.list_session_users(session).await?;
                    if json {
                        let items: Vec<_> = resp.users.iter().map(|u| {
                            serde_json::json!({
                                "session_id": u.session_id,
                                "user_id": u.user_id,
                                "role": u.role,
                                "joined_at": u.joined_at,
                            })
                        }).collect();
                        println!("{}", serde_json::to_string(&items)?);
                        return Ok(());
                    }
                    if resp.users.is_empty() {
                        println!("{}", "No users in session.".dimmed());
                    } else {
                        let mut table = DockerTable::new(vec!["User ID", "Role", "Joined"]);
                        for u in &resp.users {
                            table.add_row(vec![
                                u.user_id.clone(),
                                u.role.clone(),
                                u.joined_at.clone(),
                            ]);
                        }
                        table.print();
                    }
                }
            }
        }
    }

    Ok(())
}

fn session_to_json(session: &crate::zem::Session) -> serde_json::Value {
    serde_json::json!({
        "id": session.id,
        "name": session.name,
        "owner_user_id": session.owner_user_id,
        "focused_workspace_id": session.focused_workspace_id,
        "focused_tab_id": session.focused_tab_id,
        "focused_pane_id": session.focused_pane_id,
        "locked": session.locked,
        "created_at": session.created_at,
        "last_active_at": session.last_active_at,
    })
}

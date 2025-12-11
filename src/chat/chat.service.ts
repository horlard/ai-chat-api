import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { OpenAIService } from 'src/openai/openai.service';
import { PrismaService } from 'src/prisma/prisma.service';
import { ChatCompletionMessageParam } from 'openai/resources';

@Injectable()
export class ChatService {
  constructor(
    private prismaService: PrismaService,
    private openaiService: OpenAIService,
  ) {}
  async listChats() {
    return this.prismaService.chat.findMany({
      select: {
        id: true,
        messages: true,
        createdAt: true,
        updatedAt: true,
        title: true,
      },
      orderBy: {
        createdAt: 'desc',
      },
    });
  }

  async getChat(chatId: string) {
    const chat = await this.prismaService.chat.findUnique({
      where: {
        id: chatId,
      },
      select: {
        id: true,
        messages: true,
        createdAt: true,
        updatedAt: true,
        title: true,
      },
    });

    if (!chat) {
      throw new NotFoundException('Chat not found');
      return;
    }

    return chat;
  }

  async *sendMessage(
    content: string,
    chatId: string,
  ): AsyncGenerator<{
    role: string | undefined;
    content: string;
  }> {
    let chat = await this.prismaService.chat.findUnique({
      where: {
        id: chatId,
      },
      include: {
        messages: true,
      },
    });

    if (!chat) {
      chat = await this.prismaService.chat.create({
        data: {
          id: chatId,
          title: 'New Chat',
          messages: {
            create: {
              role: 'USER',
              content,
            },
          },
        },
        include: { messages: true },
      });
    }

    try {
      let chatTitle = chat.title;
      const messages: Array<ChatCompletionMessageParam> = chat.messages.map(
        (message) => ({
          role: message.role.toLowerCase() as 'user' | 'assistant',
          content: message.content,
        }),
      );
      messages.push({ role: 'user', content });

      if (chatTitle === 'New Chat') {
        // For title generation, we need non-streaming response
        const titleStream = await this.openaiService.generateChatCompletions([
          ...messages,
          {
            role: 'user',
            content:
              'Generate a short title for this conversation in less than 5 words.',
          },
        ]);

        let titleContent = '';
        for await (const chunk of titleStream) {
          if (chunk.choices[0]?.delta?.content) {
            titleContent += chunk.choices[0].delta.content;
          }
        }

        chatTitle = titleContent.trim();

        console.log('Generated chat title:', chatTitle);

        await this.prismaService.chat.update({
          where: {
            id: chat.id,
          },
          data: {
            title: chatTitle,
          },
        });
      } else {
        await this.prismaService.chat.update({
          where: {
            id: chat.id,
          },
          data: {
            messages: {
              create: {
                role: 'USER',
                content,
              },
            },
          },
        });
      }

      const response =
        await this.openaiService.generateChatCompletions(messages);

      // Collect the streamed response
      let assistantContent = '';
      for await (const chunk of response) {
        if (chunk.choices[0]?.delta?.content) {
          assistantContent += chunk.choices[0].delta.content;
          yield {
            role: 'ASSISTANT',
            content: chunk.choices[0].delta.content,
          };
        }
      }

      await this.prismaService.chat.update({
        where: {
          id: chat.id,
        },
        data: {
          messages: {
            create: {
              role: 'ASSISTANT',
              content: assistantContent,
            },
          },
        },
        include: {
          messages: true,
        },
      });
    } catch {
      throw new ForbiddenException('Failed to add message');
    }
  }
}
